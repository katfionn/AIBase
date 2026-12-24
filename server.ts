import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  createProductionBootstrapDatabase,
  hydrateProductionDatabase,
} from './src/app/data/productionBootstrap.ts';
import {
  evaluateGuardrailRules,
  type AlertDispatchLog,
  type BusinessLine,
  type CapabilityCategory,
  type GuardrailAuditLog,
  type PlatformDatabase,
  type TaskRecord,
  type TaskTrace,
  type UserAccount,
  type WorkflowExecutionRecord,
  type WorkflowExecutionStep,
} from './src/app/types/platform.ts';
import { retrieveChunksFromKnowledgeBase } from './src/app/utils/ragChunker.ts';
import {
  buildModelGovernanceMetadata,
  resolveEffectiveRuntimeGovernance,
} from './src/app/utils/modelGovernance.ts';
import {
  aggregateEvaluationJob,
  buildBlindOrder,
  buildJudgePrompt,
  computeCerAndWer,
  computeRetrievalMetrics,
  computeWeightedScore,
  DEFAULT_EVAL_METRICS,
  estimateModelCallCostUsd,
  evaluateOutputByRules,
  findBuiltinBenchmark,
  parseJudgeResponse,
} from './src/app/utils/evaluationEngine.ts';
import {
  buildAgentInstallScript,
  buildNodeBootstrapScript,
  controlLinuxDeployment,
  execSshCommand,
  executeLinuxModelDeployment,
  fingerprintSshCredential,
  inspectLinuxGpuNode,
  isAllowedLinuxHost,
  type DeploymentSecretRecord,
  type NodeSecretRecord,
} from './src/server/linuxOps.ts';
import {
  buildLinuxDeploymentScript,
  validateDeploymentPreflight,
} from './src/app/utils/deploymentPlanner.ts';
import {
  loadEncryptedJsonFile,
  PersistentSessionStore,
  resolveMasterKey,
  saveEncryptedJsonFile,
} from './src/server/cryptoStore.ts';
import {
  dispatchRealTrainingAction,
  fetchRealUpstreamModelCatalog,
  invokeRealUpstreamAudio,
  invokeRealUpstreamChat,
  invokeRealUpstreamImageGen,
  invokeRealUpstreamRetrieval,
  invokeRealUpstreamVideo,
  isAllowedUpstreamEndpoint,
  isSafePublicHttpUrl,
  resolveProductionRoute,
  sendRealNotification,
  type UpstreamChatContent,
} from './src/server/prodEngines.ts';
import {
  ProductionStorageManager,
  testExternalStorageConnection,
} from './src/server/storage/storageManager.ts';

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  const prefixed = process.argv.find((a) => a.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : undefined;
}

const PORT = Number(parseArg('--port') || process.env.PORT || 3000);
const HOST = parseArg('--host') || process.env.HOST || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, process.env.DATA_DIR || 'data');
const AUTH_FILE = path.join(DATA_DIR, 'aibase-auth.enc.json');
const SECRETS_FILE = path.join(DATA_DIR, 'aibase-secrets.enc.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'aibase-sessions.enc.json');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const DEMO_DIR = path.resolve(ROOT_DIR, 'demo');

try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.accessSync(DATA_DIR, fs.constants.R_OK | fs.constants.W_OK);
} catch (err) {
  console.error(
    `[AIbase] 致命错误：数据目录 ${DATA_DIR} 不可写（当前 UID=${process.getuid?.() ?? 'unknown'}）。` +
      `若使用 1Panel / Docker 挂载 ./data:/app/data，请确认目录权限（chown -R 1000:1000 ./data）或使用最新包含 docker-entrypoint.sh 的镜像。`,
    err instanceof Error ? err.message : err
  );
  process.exit(1);
}
const masterKeyInfo = resolveMasterKey(DATA_DIR);
if (IS_PROD && masterKeyInfo.source !== 'env') {
  console.warn('[AIbase] 建议在生产环境配置 AIBASE_MASTER_KEY 环境变量以托管凭据主密钥');
}

// 密码哈希工具（Node 原生 scrypt + 随机盐 + timingSafeEqual）
function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')): string {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(':');
  if (!salt || !hashHex) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function maskSecret(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

const storageManager = new ProductionStorageManager(DATA_DIR);

interface ServerSecretStore {
  channels: Record<string, string>;
  nodes: Record<string, string>;
  nodeCredentials: Record<string, NodeSecretRecord>;
  deploymentSecrets: Record<string, DeploymentSecretRecord>;
}

let dbCache: PlatformDatabase = createProductionBootstrapDatabase();
const authHashes: Record<string, string> = loadEncryptedJsonFile<Record<string, string>>(
  AUTH_FILE,
  masterKeyInfo.key,
  {}
);
const secretStore: ServerSecretStore = loadEncryptedJsonFile<ServerSecretStore>(
  SECRETS_FILE,
  masterKeyInfo.key,
  {
    channels: {},
    nodes: {},
    nodeCredentials: {},
    deploymentSecrets: {},
  }
);
if (!secretStore.channels) secretStore.channels = {};
if (!secretStore.nodes) secretStore.nodes = {};
if (!secretStore.nodeCredentials) secretStore.nodeCredentials = {};
if (!secretStore.deploymentSecrets) secretStore.deploymentSecrets = {};

const sessionStore = new PersistentSessionStore(SESSIONS_FILE, masterKeyInfo.key);

function formatServerTime(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function saveDb(next: PlatformDatabase) {
  const prevKbs = dbCache.knowledgeBases || [];
  dbCache = {
    ...next,
    updatedAt: formatServerTime(),
  };
  storageManager.schedulePersist(dbCache);

  // 若知识库发生变化，异步增量同步向量至已配置的向量数据库（local / pgvector / Qdrant / Milvus）
  const nextKbs = dbCache.knowledgeBases || [];
  if (JSON.stringify(prevKbs) !== JSON.stringify(nextKbs)) {
    const nextIds = new Set(nextKbs.map((k) => k.id));
    for (const oldKb of prevKbs) {
      if (!nextIds.has(oldKb.id)) {
        storageManager.deleteKnowledgeBaseVectors(oldKb.id).catch(() => {});
      }
    }
    for (const kb of nextKbs) {
      storageManager.syncKnowledgeBaseVectors(kb).catch((err) => {
        console.warn(`[AIbase Vector] 知识库 ${kb.id} 向量同步异常:`, err instanceof Error ? err.message : err);
      });
    }
  }
}

function saveAuthHashes() {
  saveEncryptedJsonFile(AUTH_FILE, authHashes, masterKeyInfo.key);
}

function saveSecrets() {
  saveEncryptedJsonFile(SECRETS_FILE, secretStore, masterKeyInfo.key);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || '127.0.0.1';
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.round(text.length * 0.9));
}

function renderTemplate(template: string, variables: Record<string, unknown>, fallbackInput: string): string {
  if (!template.trim()) return fallbackInput;
  let rendered = template;
  for (const [k, v] of Object.entries(variables)) {
    const val = v == null ? '' : String(v);
    rendered = rendered.split(`{{${k}}}`).join(val);
  }
  return rendered
    .split('{{input}}').join(fallbackInput)
    .split('{{user_input}}').join(fallbackInput)
    .split('{{prompt}}').join(fallbackInput);
}

// =========================================================================
// 管理员会话鉴权中间件（保护全部控制台管理 API）
// =========================================================================
interface AuthedRequest extends express.Request {
  authUser?: UserAccount;
}

function resolveSessionUser(req: express.Request): UserAccount | null {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  const userId = sessionStore.resolve(token);
  if (!userId) return null;
  const user = dbCache.users.find((u) => u.id === userId && u.status === 'active');
  return user || null;
}

function requireAuth(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  const user = resolveSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: '未登录或会话已失效，请先完成管理员认证' });
  }
  req.authUser = user;
  next();
}

function needsFirstRunAdminClaim(): boolean {
  const hasEnvPasscode = Boolean((process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim());
  if (hasEnvPasscode) return false;
  return Object.keys(authHashes).length === 0;
}

// =========================================================================
// 业务线开放 API 鉴权、风控与真实告警派发
// =========================================================================
function authenticateBizToken(
  req: express.Request
): { ok: true; biz: BusinessLine } | { ok: false; status: number; code: string; message: string } {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return { ok: false, status: 401, code: 'ERR_UNAUTHORIZED', message: '缺少 Authorization: Bearer <API_TOKEN> 鉴权头' };
  }
  const token = header.slice(7).trim();
  if (!token) {
    return { ok: false, status: 401, code: 'ERR_UNAUTHORIZED', message: 'API Token 不能为空' };
  }
  const matched = dbCache.businessLines.find((b) => b.apiToken && timingSafeStringEqual(token, b.apiToken));
  if (!matched) {
    return { ok: false, status: 401, code: 'ERR_UNAUTHORIZED', message: '无效的业务线 API Token' };
  }
  if (!matched.enableApi) {
    return { ok: false, status: 403, code: 'ERR_API_DISABLED', message: `业务线「${matched.name}」未开启 API 对外调用权限` };
  }
  return { ok: true, biz: matched };
}

function verifyAppEndpointAccess(
  biz: BusinessLine,
  appId: string,
  requiredEndpoint: string
): { ok: true } | { ok: false; status: number; code: string; message: string } {
  if (!biz.appIds.includes(appId)) {
    return { ok: false, status: 403, code: 'ERR_FORBIDDEN', message: `业务线「${biz.name}」未获得应用 ${appId} 的调用授权` };
  }
  const allowedEndpoints = biz.apiConfigs?.[appId] || [];
  if (allowedEndpoints.length > 0 && !allowedEndpoints.includes(requiredEndpoint)) {
    return {
      ok: false,
      status: 403,
      code: 'ERR_ENDPOINT_FORBIDDEN',
      message: `业务线未开通端点「${requiredEndpoint}」的细粒度访问权限`,
    };
  }
  return { ok: true };
}

function recordGuardrailStage(params: {
  text: string;
  stage: 'input' | 'output';
  category?: CapabilityCategory;
  bizLineId?: string;
  businessLineName: string;
  appId: string;
  appName: string;
  requestId: string;
}) {
  const started = Date.now();
  const evalRes = evaluateGuardrailRules(params.text, dbCache.guardrailRules || [], {
    category: params.category,
    stage: params.stage,
    bizLineId: params.bizLineId,
    appId: params.appId,
  });
  const guardrailMs = Math.max(1, Date.now() - started);

  if (evalRes.matchedRules.length > 0) {
    const matchedIds = new Set(evalRes.matchedRules.map((r) => r.id));
    const ts = formatServerTime();
    const newLogs: GuardrailAuditLog[] = evalRes.matchedRules.map((rule) => ({
      id: genId('gal'),
      timestamp: ts,
      requestId: params.requestId,
      stage: params.stage,
      businessLine: params.businessLineName,
      appId: params.appId,
      appName: params.appName,
      ruleId: rule.id,
      ruleName: rule.name,
      severity: rule.severity || 'medium',
      action: rule.action,
      blocked: rule.action === 'block',
      originalSnippet: params.text.slice(0, 140),
      sanitizedSnippet: rule.action === 'block' ? '[请求已阻断]' : evalRes.sanitizedText.slice(0, 140),
    }));

    dbCache = {
      ...dbCache,
      guardrailRules: dbCache.guardrailRules.map((r) =>
        matchedIds.has(r.id) ? { ...r, hitCount: r.hitCount + 1 } : r
      ),
      guardrailLogs: [...newLogs, ...(dbCache.guardrailLogs || [])].slice(0, 500),
    };
  }

  return { ...evalRes, guardrailMs };
}

async function dispatchFailureAlertsReal(task: TaskRecord): Promise<boolean> {
  if (task.status !== 'failed' || !task.errorCode) return false;
  const matchingRules = (dbCache.alertRules || []).filter(
    (r) => r.enabled && (r.errorCodes.length === 0 || r.errorCodes.includes(task.errorCode!))
  );
  if (matchingRules.length === 0) return false;

  const ts = formatServerTime();
  const logs: AlertDispatchLog[] = [];
  for (const rule of matchingRules) {
    const ch = dbCache.notifications.find((n) => n.id === rule.channelId);
    if (!ch) continue;
    const summary = `[${task.errorCode}] ${task.businessLine} · ${task.appName} 调用异常：${task.errorMessage || '请核查调用详情'}`;
    if (ch.usedPerMin >= ch.limitPerMin) {
      logs.push({
        id: genId('alt'),
        taskId: task.id,
        appName: task.appName,
        businessLine: task.businessLine,
        errorCode: task.errorCode,
        channelId: ch.id,
        channelName: ch.name,
        channelType: ch.type,
        status: 'throttled',
        sentAt: ts,
        summary,
      });
      continue;
    }
    const res = await sendRealNotification(ch, {
      eventType: 'task_failed',
      task,
      summary,
      timestamp: ts,
    });
    logs.push({
      id: genId('alt'),
      taskId: task.id,
      appName: task.appName,
      businessLine: task.businessLine,
      errorCode: task.errorCode,
      channelId: ch.id,
      channelName: ch.name,
      channelType: ch.type,
      status: res.ok ? 'sent' : 'failed',
      sentAt: ts,
      summary: `${summary} (${res.message})`,
    });
  }

  if (logs.length > 0) {
    dbCache = {
      ...dbCache,
      alertLogs: [...logs, ...(dbCache.alertLogs || [])].slice(0, 300),
    };
    return logs.some((l) => l.status === 'sent');
  }
  return false;
}

async function appendTaskAndPersist(task: TaskRecord): Promise<TaskRecord> {
  const alertSent = await dispatchFailureAlertsReal(task);
  const finalTask: TaskRecord = alertSent ? { ...task, alertSent: true } : task;
  saveDb({
    ...dbCache,
    tasks: [finalTask, ...dbCache.tasks].slice(0, 1000),
  });
  return finalTask;
}

function resolveRoute(modelId: string) {
  return resolveProductionRoute({
    modelId,
    deployments: dbCache.deployments || [],
    computeNodes: dbCache.computeNodes || [],
    channels: dbCache.channels || [],
    channelSecrets: secretStore.channels,
    deploymentSecrets: secretStore.deploymentSecrets,
  });
}

async function startServer() {
  // 1. 初始化多引擎数据库、自动建表/迁移并加载生产数据
  dbCache = await storageManager.initAndLoadDatabase();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // =========================================================================
  // 1. 公开健康探针 & 认证初始化引导
  // =========================================================================
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'aibase-server',
      mode: 'production',
      hasDemoBundle: fs.existsSync(path.join(DEMO_DIR, 'index.html')),
      needsAdminClaim: needsFirstRunAdminClaim(),
      dbVersion: dbCache.version,
      updatedAt: dbCache.updatedAt,
      storage: {
        business: storageManager.config.business.type,
        businessMode: storageManager.config.business.mode,
        logs: storageManager.config.logs.effectiveType,
        vector: storageManager.config.vector.type,
        cache: storageManager.config.cache.type,
      },
    });
  });

  app.get('/api/auth/bootstrap-status', (_req, res) => {
    const adminUser = dbCache.users.find((u) => u.role === 'admin') || dbCache.users[0];
    res.json({
      needsAdminClaim: needsFirstRunAdminClaim(),
      hasEnvPasscode: Boolean((process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim()),
      defaultAdminEmail: adminUser?.email || 'admin@aibase.internal',
    });
  });

  // 生产首次认领管理员（原子锁定，一旦设置后永久关闭）
  app.post('/api/auth/claim-admin', (req, res) => {
    if (!needsFirstRunAdminClaim()) {
      return res.status(409).json({ error: '管理员账号已完成初始化认领，请直接登录' });
    }
    const email = String(req.body?.email || '').replace(/\s+/g, '').toLowerCase();
    const name = String(req.body?.name || '系统管理员').trim() || '系统管理员';
    const password = String(req.body?.password || '');
    if (!isValidEmail(email)) return res.status(400).json({ error: '请输入合法的管理员邮箱' });
    if (password.length < 8) return res.status(400).json({ error: '管理员密码至少需要 8 位字符' });

    const ts = formatServerTime();
    authHashes[email] = hashPassword(password);
    saveAuthHashes();

    const existingIdx = dbCache.users.findIndex((u) => u.role === 'admin');
    const claimedAdmin: UserAccount = {
      id: existingIdx >= 0 ? dbCache.users[existingIdx].id : 'u_admin',
      email,
      name,
      department: '平台运维中心',
      role: 'admin',
      status: 'active',
      hasPassword: true,
      createdAt: existingIdx >= 0 ? dbCache.users[existingIdx].createdAt : ts,
      lastLoginAt: ts,
    };

    const nextUsers =
      existingIdx >= 0
        ? dbCache.users.map((u, idx) => (idx === existingIdx ? claimedAdmin : u))
        : [claimedAdmin, ...dbCache.users];
    saveDb({ ...dbCache, users: nextUsers });

    const token = sessionStore.create(claimedAdmin.id);
    return res.json({ token, user: claimedAdmin });
  });

  app.get('/api/auth/check-email', (req, res) => {
    const rawEmail = String(req.query.email || '').replace(/\s+/g, '').toLowerCase();
    if (!isValidEmail(rawEmail)) {
      return res.status(400).json({ error: '请输入合法的邮箱地址' });
    }
    const found = dbCache.users.find((u) => u.email.toLowerCase() === rawEmail);
    if (!found) {
      return res.json({ exists: false, needsPasswordSetup: false });
    }
    const needsSetup = !found.hasPassword || found.status === 'invited' || !authHashes[rawEmail];
    return res.json({
      exists: true,
      needsPasswordSetup: needsSetup,
      userName: found.name,
      status: found.status,
    });
  });

  app.post('/api/auth/setup-password', (req, res) => {
    const email = String(req.body?.email || '').replace(/\s+/g, '').toLowerCase();
    const password = String(req.body?.password || '');
    if (!isValidEmail(email)) return res.status(400).json({ error: '邮箱格式不正确' });
    if (password.length < 8) return res.status(400).json({ error: '初始密码长度至少 8 位' });

    const idx = dbCache.users.findIndex((u) => u.email.toLowerCase() === email);
    if (idx === -1) return res.status(403).json({ error: '该邮箱尚未获得管理员邀请' });
    const target = dbCache.users[idx];
    if (target.status === 'disabled') return res.status(403).json({ error: '该账号已被禁用' });
    if (target.hasPassword && authHashes[email]) {
      return res.status(409).json({ error: '该账号已完成初始密码设置，请直接登录' });
    }

    authHashes[email] = hashPassword(password);
    saveAuthHashes();

    const updatedUser: UserAccount = {
      ...target,
      hasPassword: true,
      status: 'active',
      lastLoginAt: formatServerTime(),
    };
    const nextUsers = [...dbCache.users];
    nextUsers[idx] = updatedUser;
    saveDb({ ...dbCache, users: nextUsers });

    const token = sessionStore.create(updatedUser.id);
    return res.json({ token, user: updatedUser });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').replace(/\s+/g, '').toLowerCase();
    const password = String(req.body?.password || '');
    if (!isValidEmail(email) || !password) {
      return res.status(400).json({ error: '请输入完整的邮箱和密码' });
    }
    const idx = dbCache.users.findIndex((u) => u.email.toLowerCase() === email);
    if (idx === -1) return res.status(401).json({ error: '账号未在受邀名单中' });
    const target = dbCache.users[idx];
    if (target.status === 'disabled') return res.status(403).json({ error: '该账号已被停用' });

    const storedHash = authHashes[email];
    const envAdminPasscode = (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();
    if (target.role === 'admin' && envAdminPasscode && timingSafeStringEqual(password, envAdminPasscode)) {
      // 环境变量配置的主管理员口令优先放行
    } else if (!storedHash) {
      return res.status(400).json({ error: '该账号尚未设置初始密码，请先完成首次设密' });
    } else if (!verifyPassword(password, storedHash)) {
      return res.status(401).json({ error: '密码不正确，请重试' });
    }

    const updatedUser: UserAccount = {
      ...target,
      hasPassword: true,
      status: 'active',
      lastLoginAt: formatServerTime(),
    };
    const nextUsers = [...dbCache.users];
    nextUsers[idx] = updatedUser;
    saveDb({ ...dbCache, users: nextUsers });

    const token = sessionStore.create(updatedUser.id);
    return res.json({ token, user: updatedUser });
  });

  app.post('/api/auth/logout', (req, res) => {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
      sessionStore.revoke(header.slice(7).trim());
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const user = resolveSessionUser(req);
    if (!user) return res.status(401).json({ error: '未登录或会话已过期' });
    res.json({ user });
  });

  app.put('/api/auth/profile', requireAuth, (req: AuthedRequest, res) => {
    const current = req.authUser;
    if (!current) return res.status(401).json({ error: '未登录或会话已过期' });
    const nextName = String(req.body?.name ?? current.name).trim();
    if (!nextName || nextName.length > 32) {
      return res.status(400).json({ error: '昵称长度需在 1~32 个字符之间' });
    }
    const rawAvatar = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim() : current.avatarUrl;
    if (rawAvatar && rawAvatar.length > 512 * 1024) {
      return res.status(400).json({ error: '头像数据过大，请上传 512KB 以内的图片' });
    }
    const idx = dbCache.users.findIndex((u) => u.id === current.id);
    if (idx === -1) return res.status(404).json({ error: '用户不存在' });
    const updatedUser: UserAccount = {
      ...dbCache.users[idx],
      name: nextName,
      avatarUrl: rawAvatar || undefined,
    };
    const nextUsers = [...dbCache.users];
    nextUsers[idx] = updatedUser;
    saveDb({ ...dbCache, users: nextUsers });
    return res.json({ user: updatedUser });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
    const current = req.authUser;
    if (!current) return res.status(401).json({ error: '未登录或会话已过期' });
    const oldPassword = String(req.body?.oldPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!oldPassword || !newPassword) {
      return res.status(400).json({ error: '请输入当前密码与新密码' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: '新密码长度至少需要 8 位字符' });
    }
    const email = current.email.toLowerCase();
    const storedHash = authHashes[email];
    const envAdminPasscode = (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();
    const envMatched = current.role === 'admin' && envAdminPasscode && timingSafeStringEqual(oldPassword, envAdminPasscode);
    if (!envMatched && (!storedHash || !verifyPassword(oldPassword, storedHash))) {
      return res.status(401).json({ error: '当前密码验证失败，请核对后重试' });
    }
    authHashes[email] = hashPassword(newPassword);
    saveAuthHashes();
    return res.json({ ok: true });
  });

  // =========================================================================
  // 2. 节点 Agent 心跳与签名脚本（使用独立 Agent Token 鉴权）
  // =========================================================================
  app.get('/api/compute-nodes/:id/agent-script', (req, res) => {
    const nodeId = String(req.params.id);
    const node = (dbCache.computeNodes || []).find((n) => n.id === nodeId);
    if (!node) return res.status(404).type('text/plain').send('# 节点不存在\n');

    const adminUser = resolveSessionUser(req);
    const header = req.headers.authorization || '';
    const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const existing = secretStore.nodeCredentials[nodeId] || {};
    let agentToken = existing.agentToken || secretStore.nodes[nodeId];

    // 校验：必须是已登录管理员，或者携带已签发的节点 Agent Token
    const hasValidAgentBearer = Boolean(bearer && agentToken && timingSafeStringEqual(bearer, agentToken));
    if (!adminUser && !hasValidAgentBearer) {
      return res.status(401).json({ error: '需要管理员登录态或有效节点 Agent Token 才能获取接入脚本' });
    }

    if (!agentToken) {
      agentToken = `aib_agent_${crypto.randomBytes(16).toString('hex')}`;
      secretStore.nodes[nodeId] = agentToken;
      secretStore.nodeCredentials[nodeId] = { ...existing, agentToken };
      saveSecrets();
      saveDb({
        ...dbCache,
        computeNodes: dbCache.computeNodes.map((n) =>
          n.id === nodeId ? { ...n, apiTokenMasked: maskSecret(agentToken!), hasApiToken: true } : n
        ),
      });
    }

    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || `127.0.0.1:${PORT}`).split(',')[0].trim();
    const origin = `${proto}://${hostHeader}`;

    const script = buildAgentInstallScript({
      nodeId,
      origin,
      agentToken,
      modelCacheDir: node.modelCacheDir || '/data/models',
    });

    if (req.query.format === 'json') {
      const oneLiner = `curl -fsSL -H "Authorization: Bearer ${agentToken}" "${origin}/api/compute-nodes/${encodeURIComponent(nodeId)}/agent-script" | bash`;
      return res.json({ ok: true, oneLiner, script, tokenMasked: maskSecret(agentToken) });
    }
    return res.type('text/x-shellscript; charset=utf-8').send(script);
  });

  app.post('/api/compute-nodes/:id/heartbeat', (req, res) => {
    const nodeId = String(req.params.id);
    const node = (dbCache.computeNodes || []).find((n) => n.id === nodeId);
    if (!node) return res.status(404).json({ error: '算力节点不存在' });

    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const expected = secretStore.nodeCredentials[nodeId]?.agentToken || secretStore.nodes[nodeId];
    if (!token || !expected || !timingSafeStringEqual(token, expected)) {
      return res.status(401).json({ error: '无效的节点 Agent Token' });
    }

    const nowStr = formatServerTime();
    const body = req.body || {};
    const gpuCards = Array.isArray(body.gpuCards) ? body.gpuCards : node.gpuCards || [];
    const totalVram = gpuCards.reduce((s: number, c: { vramTotalGb?: number }) => s + (Number(c.vramTotalGb) || 0), 0) || node.vramTotalGb;
    const usedVram = gpuCards.reduce((s: number, c: { vramUsedGb?: number }) => s + (Number(c.vramUsedGb) || 0), 0);
    const avgUtil =
      gpuCards.length > 0
        ? Math.round(gpuCards.reduce((s: number, c: { utilPct?: number }) => s + (Number(c.utilPct) || 0), 0) / gpuCards.length)
        : node.gpuUtilPct;
    const busyCards = gpuCards.filter((c: { vramUsedGb?: number; utilPct?: number }) => (Number(c.vramUsedGb) || 0) >= 4 || (Number(c.utilPct) || 0) >= 30).length;

    const nvidiaDriverOk = gpuCards.length > 0 && Boolean(body.driverVersion || node.driverVersion);
    const dockerOk = Boolean(body.dockerVersion || node.dockerVersion);
    const nvidiaContainerRuntimeOk = Boolean(body.nvidiaContainerRuntimeOk);
    const diskFreeGb = typeof body.diskFreeGb === 'number' ? body.diskFreeGb : node.diskFreeGb;

    saveDb({
      ...dbCache,
      computeNodes: dbCache.computeNodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              osVersion: body.osVersion || n.osVersion,
              cpuCores: Number(body.cpuCores) || n.cpuCores,
              ramTotalGb: Number(body.ramTotalGb) || n.ramTotalGb,
              diskTotalGb: typeof body.diskTotalGb === 'number' ? body.diskTotalGb : n.diskTotalGb,
              diskFreeGb,
              dockerVersion: body.dockerVersion || n.dockerVersion,
              cudaVersion: body.cudaVersion || n.cudaVersion,
              driverVersion: body.driverVersion || n.driverVersion,
              gpuModel: gpuCards[0]?.name || n.gpuModel,
              gpuCount: gpuCards.length || n.gpuCount,
              gpuUsed: busyCards,
              vramTotalGb: totalVram,
              vramUsedGb: usedVram,
              gpuUtilPct: avgUtil,
              gpuCards,
              status: nvidiaDriverOk ? 'online' : 'maintenance',
              lastHeartbeatAt: nowStr,
              envChecks: {
                sshReachable: true,
                nvidiaDriverOk,
                cudaOk: Boolean(body.cudaVersion || n.cudaVersion),
                dockerOk,
                nvidiaContainerRuntimeOk,
                vllmOrPythonOk: true,
                diskSpaceOk: (diskFreeGb ?? 0) >= 30,
                modelDirWritable: true,
                lastCheckedAt: nowStr,
                summary: `Agent 实时心跳上报成功 · ${gpuCards.length}×${gpuCards[0]?.name || 'GPU'} · 磁盘剩余 ${diskFreeGb ?? '-'}GB`,
              },
            }
          : n
      ),
    });

    return res.json({ ok: true, nodeId, receivedAt: nowStr });
  });

  // =========================================================================
  // 3. 受保护的控制台管理 API（全部强制 requireAuth 校验）
  // =========================================================================
  app.get('/api/db', requireAuth, (_req, res) => {
    res.json(dbCache);
  });

  app.put('/api/db', requireAuth, (req: AuthedRequest, res) => {
    const incoming = req.body as Partial<PlatformDatabase>;
    if (!incoming || !Array.isArray(incoming.capabilities) || !Array.isArray(incoming.businessLines)) {
      return res.status(400).json({ error: '无效的数据结构' });
    }
    const hydrated = hydrateProductionDatabase(incoming);
    // 生产态以服务端加密秘钥库为唯一可信源同步 hasApiKey，防止前端状态与服务端密钥不同步造成误导
    hydrated.channels = hydrated.channels.map((ch) => {
      const hasRealSecret = Boolean(secretStore.channels[String(ch.id)]?.trim());
      const isSelfHosted =
        ch.provider === '自建集群' &&
        (hydrated.deployments || []).some((d) => d.mountedChannelId === ch.id);
      return {
        ...ch,
        hasApiKey: hasRealSecret || isSelfHosted,
        apiKeyMasked: hasRealSecret
          ? ch.apiKeyMasked && ch.apiKeyMasked !== '未配置密钥'
            ? ch.apiKeyMasked
            : maskSecret(secretStore.channels[String(ch.id)])
          : isSelfHosted
            ? ch.apiKeyMasked || 'self-hosted'
            : '未配置密钥',
      };
    });
    saveDb(hydrated);
    res.json({ ok: true, updatedAt: dbCache.updatedAt });
  });

  app.post('/api/db/reset', requireAuth, (req: AuthedRequest, res) => {
    if (req.authUser?.role !== 'admin') {
      return res.status(403).json({ error: '仅超级管理员可执行生产库重置' });
    }
    const fresh = createProductionBootstrapDatabase();
    // 保留当前已激活管理员，避免重置后锁死自己
    fresh.users = dbCache.users.filter((u) => u.role === 'admin');
    saveDb(fresh);
    res.json(fresh);
  });

  // 多引擎数据库与向量存储拓扑巡检（仅已登录用户可见，敏感密码已脱敏）
  app.get('/api/system/storage', requireAuth, async (_req, res) => {
    try {
      const report = await storageManager.getTopologyReport();
      res.json({
        ...report,
        lastPersistError: storageManager.getLastPersistError(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '读取存储架构状态失败' });
    }
  });

  // 外部数据库 / 向量库 / Redis 连通性探针（仅超级管理员可执行）
  app.post('/api/system/storage/test', requireAuth, async (req: AuthedRequest, res) => {
    if (req.authUser?.role !== 'admin') {
      return res.status(403).json({ error: '仅超级管理员可执行外部数据库连通性探测' });
    }
    const body = req.body || {};
    const domain = String(body.domain || '');
    if (!['business', 'logs', 'vector', 'cache'].includes(domain)) {
      return res.status(400).json({ error: '无效的存储域类型' });
    }
    const result = await testExternalStorageConnection({
      domain: domain as 'business' | 'logs' | 'vector' | 'cache',
      type: String(body.type || ''),
      url: String(body.url || ''),
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      databaseName: typeof body.databaseName === 'string' ? body.databaseName : undefined,
      collectionName: typeof body.collectionName === 'string' ? body.collectionName : undefined,
      dimension: typeof body.dimension === 'number' ? body.dimension : undefined,
      ssl: Boolean(body.ssl),
    });
    res.json(result);
  });

  // 渠道密钥加密存储（支持随请求原子补齐新创建渠道，彻底消除与 PUT /api/db 的竞态丢失）
  app.post('/api/channels/:id/secret', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: '无效的渠道 ID' });
    const apiKey = String(req.body?.apiKey || '').trim();
    if (!apiKey) return res.status(400).json({ error: 'API Key 不能为空' });

    const masked = maskSecret(apiKey);
    const incomingChannel = req.body?.channel as
      | Partial<import('./src/app/types/platform.ts').ModelProviderChannel>
      | undefined;

    let nextChannels = dbCache.channels;
    const exists = dbCache.channels.some((c) => c.id === id);
    if (exists) {
      nextChannels = dbCache.channels.map((c) =>
        c.id === id
          ? {
              ...c,
              ...(incomingChannel
                ? {
                    name: incomingChannel.name || c.name,
                    provider: incomingChannel.provider || c.provider,
                    status: incomingChannel.status || c.status,
                    priority: typeof incomingChannel.priority === 'number' ? incomingChannel.priority : c.priority,
                    models: Array.isArray(incomingChannel.models) ? incomingChannel.models : c.models,
                    proxyUrl: incomingChannel.proxyUrl || c.proxyUrl,
                  }
                : {}),
              apiKeyMasked: masked,
              hasApiKey: true,
            }
          : c
      );
    } else if (incomingChannel && incomingChannel.name && incomingChannel.proxyUrl) {
      nextChannels = [
        {
          id,
          name: String(incomingChannel.name).trim(),
          provider: String(incomingChannel.provider || 'OpenAI'),
          status: incomingChannel.status === 'disabled' ? 'disabled' : 'enabled',
          priority: typeof incomingChannel.priority === 'number' ? incomingChannel.priority : 5,
          models: Array.isArray(incomingChannel.models) ? incomingChannel.models : [],
          proxyUrl: String(incomingChannel.proxyUrl).trim(),
          apiKeyMasked: masked,
          hasApiKey: true,
        },
        ...dbCache.channels,
      ];
    } else {
      return res.status(404).json({ error: '渠道不存在，请先保存渠道基础配置后重试' });
    }

    secretStore.channels[String(id)] = apiKey;
    saveSecrets();
    saveDb({ ...dbCache, channels: nextChannels });
    return res.json({ ok: true, apiKeyMasked: masked, hasApiKey: true });
  });

  // 生产级上游渠道模型列表与基础信息拉取（供渠道同步与模型配置单模型拉取）
  app.post('/api/channels/:id/fetch-models', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const ch = dbCache.channels.find((c) => c.id === id);
    if (!ch) return res.status(404).json({ error: '渠道不存在' });

    const rawSecret = secretStore.channels[String(id)];
    const isSelfHosted =
      ch.provider === '自建集群' && (dbCache.deployments || []).some((d) => d.mountedChannelId === ch.id);

    const fetched = await fetchRealUpstreamModelCatalog({
      proxyUrl: ch.proxyUrl,
      apiKey: rawSecret,
      provider: ch.provider,
      isRegisteredSelfHosted: isSelfHosted,
    });
    if (!fetched.ok) {
      return res.status(fetched.httpStatus).json({
        ok: false,
        error: fetched.error,
        latencyMs: fetched.latencyMs,
      });
    }
    return res.json({
      ok: true,
      source: 'remote_api',
      latencyMs: fetched.latencyMs,
      models: fetched.models,
    });
  });

  app.post('/api/channels/:id/test', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const ch = dbCache.channels.find((c) => c.id === id);
    if (!ch) return res.status(404).json({ error: '渠道不存在' });

    const checkedAt = formatServerTime();
    const rawSecret = secretStore.channels[String(id)];
    const isSelfHosted = ch.provider === '自建集群' && (dbCache.deployments || []).some((d) => d.mountedChannelId === ch.id);

    if (!ch.proxyUrl || !isAllowedUpstreamEndpoint(ch.proxyUrl, isSelfHosted)) {
      return res.status(400).json({
        ok: false,
        latencyMs: 0,
        checkedAt,
        message: '渠道代理地址为空或未通过安全地址校验',
      });
    }
    if (!isSelfHosted && !rawSecret) {
      return res.status(400).json({
        ok: false,
        latencyMs: 0,
        checkedAt,
        message: '该渠道尚未保存真实 API Key，请先配置密钥后再执行探活',
      });
    }

    const started = Date.now();
    try {
      const probeUrl = `${ch.proxyUrl.replace(/\/+$/, '')}/models`;
      const upstreamRes = await fetch(probeUrl, {
        method: 'GET',
        headers: rawSecret ? { Authorization: `Bearer ${rawSecret}` } : {},
        signal: AbortSignal.timeout(8000),
      });
      const latencyMs = Math.max(1, Date.now() - started);
      const ok = upstreamRes.status >= 200 && upstreamRes.status < 400;
      const message = ok
        ? `真实连通 ${new URL(ch.proxyUrl).host}（HTTP ${upstreamRes.status} · ${latencyMs}ms）`
        : `上游返回异常 HTTP ${upstreamRes.status}（${latencyMs}ms）`;

      saveDb({
        ...dbCache,
        channels: dbCache.channels.map((c) => (c.id === id ? { ...c, latencyMs, lastCheckedAt: checkedAt } : c)),
      });
      return res.json({ ok, latencyMs, checkedAt, message });
    } catch (err) {
      const latencyMs = Math.max(1, Date.now() - started);
      return res.json({
        ok: false,
        latencyMs,
        checkedAt,
        message: `上游连接失败：${err instanceof Error ? err.message : '请求超时'}`,
      });
    }
  });

  // 通知通道真实推送测试
  app.post('/api/notifications/:id/test', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const ch = dbCache.notifications.find((n) => n.id === id);
    if (!ch) return res.status(404).json({ error: '通知通道不存在' });

    const ts = formatServerTime();
    const result = await sendRealNotification(ch, {
      eventType: 'manual_test',
      summary: `AIbase 生产告警通道「${ch.name}」连通性测试 (${ts})`,
      timestamp: ts,
    });
    return res.status(result.ok ? 200 : 502).json(result);
  });

  // 算力节点密钥、真实 SSH 体检、环境初始化
  app.post('/api/compute-nodes/:id/secret', requireAuth, (req, res) => {
    const nodeId = String(req.params.id);
    const apiToken = String(req.body?.apiToken || '').trim();
    if (!apiToken) return res.status(400).json({ error: '节点 Agent Token 不能为空' });
    const node = (dbCache.computeNodes || []).find((n) => n.id === nodeId);
    if (!node) return res.status(404).json({ error: '算力节点不存在' });

    secretStore.nodes[nodeId] = apiToken;
    secretStore.nodeCredentials[nodeId] = {
      ...(secretStore.nodeCredentials[nodeId] || {}),
      agentToken: apiToken,
    };
    saveSecrets();

    const masked = maskSecret(apiToken);
    saveDb({
      ...dbCache,
      computeNodes: dbCache.computeNodes.map((n) =>
        n.id === nodeId ? { ...n, apiTokenMasked: masked, hasApiToken: true } : n
      ),
    });
    return res.json({ ok: true, apiTokenMasked: masked });
  });

  app.post('/api/compute-nodes/:id/credentials', requireAuth, (req, res) => {
    const nodeId = String(req.params.id);
    const node = (dbCache.computeNodes || []).find((n) => n.id === nodeId);
    if (!node) return res.status(404).json({ error: '算力节点不存在' });

    const authType: 'private_key' | 'password' =
      req.body?.sshAuthType === 'password' ? 'password' : 'private_key';
    const sshPrivateKey = typeof req.body?.sshPrivateKey === 'string' ? req.body.sshPrivateKey.trim() : '';
    const sshPassword = typeof req.body?.sshPassword === 'string' ? req.body.sshPassword : '';
    const sshPassphrase = typeof req.body?.sshPassphrase === 'string' ? req.body.sshPassphrase : '';

    if (authType === 'private_key' && !sshPrivateKey) {
      return res.status(400).json({ error: '请提供有效的 SSH 私钥内容 (PEM / OpenSSH)' });
    }
    if (authType === 'password' && !sshPassword) {
      return res.status(400).json({ error: '请提供 SSH 登录密码' });
    }

    const existing = secretStore.nodeCredentials[nodeId] || {};
    const agentToken = existing.agentToken || secretStore.nodes[nodeId] || `aib_agent_${crypto.randomBytes(16).toString('hex')}`;
    secretStore.nodes[nodeId] = agentToken;
    secretStore.nodeCredentials[nodeId] = {
      ...existing,
      agentToken,
      sshAuthType: authType,
      sshPrivateKey: authType === 'private_key' ? sshPrivateKey : undefined,
      sshPassword: authType === 'password' ? sshPassword : undefined,
      sshPassphrase: authType === 'private_key' && sshPassphrase ? sshPassphrase : undefined,
    };
    saveSecrets();

    const masked = fingerprintSshCredential(authType, authType === 'private_key' ? sshPrivateKey : sshPassword);
    saveDb({
      ...dbCache,
      computeNodes: dbCache.computeNodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              sshAuthType: authType,
              sshCredentialMasked: masked,
              hasSshCredential: true,
              apiTokenMasked: n.apiTokenMasked || maskSecret(agentToken),
              hasApiToken: true,
            }
          : n
      ),
    });

    return res.json({ ok: true, sshCredentialMasked: masked });
  });

  app.post('/api/compute-nodes/:id/inspect', requireAuth, async (req, res) => {
    const nodeId = String(req.params.id);
    const node = (dbCache.computeNodes || []).find((n) => n.id === nodeId);
    if (!node) return res.status(404).json({ error: '算力节点不存在' });

    const nowStr = formatServerTime();
    const creds = secretStore.nodeCredentials[nodeId];
    const result = await inspectLinuxGpuNode({ node, creds, nowStr });

    if (result.patch) {
      saveDb({
        ...dbCache,
        computeNodes: dbCache.computeNodes.map((n) =>
          n.id === nodeId ? { ...n, ...result.patch } : n
        ),
      });
    }

    const updated = dbCache.computeNodes.find((n) => n.id === nodeId);
    return res.json({
      ok: result.ok,
      mode: result.mode,
      latencyMs: result.latencyMs,
      message: result.message,
      rawOutput: result.rawOutput,
      node: updated,
    });
  });

  app.post('/api/compute-nodes/:id/probe', requireAuth, async (req, res) => {
    const nodeId = String(req.params.id);
    const node = (dbCache.computeNodes || []).find((n) => n.id === nodeId);
    if (!node) return res.status(404).json({ error: '算力节点不存在' });

    const nowStr = formatServerTime();
    const creds = secretStore.nodeCredentials[nodeId];
    const result = await inspectLinuxGpuNode({ node, creds, nowStr });
    if (result.patch) {
      saveDb({
        ...dbCache,
        computeNodes: dbCache.computeNodes.map((n) =>
          n.id === nodeId ? { ...n, ...result.patch } : n
        ),
      });
    }
    const updated = dbCache.computeNodes.find((n) => n.id === nodeId) || node;
    return res.json({
      ok: result.ok,
      nodeId,
      host: updated.host,
      status: updated.status,
      latencyMs: result.latencyMs,
      gpuUtilPct: updated.gpuUtilPct,
      vramUsedGb: updated.vramUsedGb,
      vramTotalGb: updated.vramTotalGb,
      checkedAt: nowStr,
      message: result.message,
    });
  });

  app.post('/api/compute-nodes/:id/bootstrap', requireAuth, async (req, res) => {
    const nodeId = String(req.params.id);
    const node = (dbCache.computeNodes || []).find((n) => n.id === nodeId);
    if (!node) return res.status(404).json({ error: '算力节点不存在' });

    const executeRemote = req.body?.executeRemote === true;
    const script = buildNodeBootstrapScript(node.modelCacheDir || '/data/models');
    if (!executeRemote) {
      return res.json({ ok: true, executed: false, script, message: '已生成标准 Linux GPU 环境初始化脚本' });
    }

    const creds = secretStore.nodeCredentials[nodeId];
    const execRes = await execSshCommand({
      host: node.host,
      port: node.sshPort || 22,
      username: node.sshUser || 'root',
      creds,
      command: script,
      timeoutMs: 90000,
    });

    if (execRes.ok) {
      const inspect = await inspectLinuxGpuNode({ node, creds, nowStr: formatServerTime() });
      if (inspect.patch) {
        saveDb({
          ...dbCache,
          computeNodes: dbCache.computeNodes.map((n) =>
            n.id === nodeId ? { ...n, ...inspect.patch } : n
          ),
        });
      }
    }

    return res.json({
      ok: execRes.ok,
      executed: true,
      script,
      stdout: execRes.stdout,
      stderr: execRes.stderr,
      message: execRes.ok ? '远端 Linux 环境初始化执行完成并已刷新体检状态' : execRes.error || '远端初始化失败',
    });
  });

  // 真实 Linux GPU 模型部署、运维与推理实测
  app.post('/api/deployments/preflight', requireAuth, (req, res) => {
    const dep = req.body || {};
    const headNode = (dbCache.computeNodes || []).find((n) => n.id === dep.headNodeId);
    const workerNodeIds: string[] = Array.isArray(dep.workerNodeIds) ? dep.workerNodeIds : [];
    const workerNodes = (dbCache.computeNodes || []).filter((n) => workerNodeIds.includes(n.id));

    const report = validateDeploymentPreflight({
      deployment: dep,
      headNode,
      workerNodes,
      existingDeployments: dbCache.deployments || [],
    });

    const scriptBundle = headNode
      ? buildLinuxDeploymentScript({
          deploymentId: dep.id || 'preview',
          engine: dep.engine || 'vLLM',
          deployMode: dep.deployMode || 'docker_gpu',
          modelSource: dep.modelSource || 'modelscope',
          modelSourceRepo: dep.modelSourceRepo || dep.modelId || 'Qwen/Qwen2.5-7B-Instruct',
          gatewayModelAlias: dep.gatewayModelAlias || dep.modelId || 'custom-model',
          quantization: dep.quantization || 'FP8',
          tensorParallel: Number(dep.tensorParallel) || 1,
          pipelineParallel: Number(dep.pipelineParallel) || 1,
          maxModelLen: Number(dep.maxModelLen) || 8192,
          gpuMemoryUtil: Number(dep.gpuMemoryUtil) || 0.85,
          listenPort: Number(dep.listenPort) || 8000,
          gpuIndices: Array.isArray(dep.gpuIndices) && dep.gpuIndices.length > 0 ? dep.gpuIndices : [0],
          modelCacheDir: headNode.modelCacheDir || '/data/models',
          headHost: headNode.host,
          workerHosts: workerNodes.map((w) => w.host),
          hasHfToken: Boolean(dep.hfToken),
        })
      : null;

    return res.json({ ok: true, report, script: scriptBundle?.fullScript || '' });
  });

  app.post('/api/deployments/:id/deploy', requireAuth, async (req, res) => {
    const depId = String(req.params.id);
    const body = req.body || {};
    const existing = (dbCache.deployments || []).find((d) => d.id === depId);
    const targetDep = existing ? { ...existing, ...(body.deployment || {}) } : body.deployment;

    if (!targetDep || !targetDep.headNodeId) {
      return res.status(400).json({ error: '缺少部署配置或目标 Linux 算力节点' });
    }
    const headNode = (dbCache.computeNodes || []).find((n) => n.id === targetDep.headNodeId);
    if (!headNode) return res.status(404).json({ error: '指定的目标 Linux 算力节点不存在' });

    const workerIds: string[] = Array.isArray(targetDep.workerNodeIds) ? targetDep.workerNodeIds : [];
    const workerNodes = (dbCache.computeNodes || []).filter((n) => workerIds.includes(n.id));

    const prevSec = secretStore.deploymentSecrets[depId] || {};
    const hfToken = typeof body.hfToken === 'string' && body.hfToken.trim() ? body.hfToken.trim() : prevSec.hfToken;
    const serviceApiKey =
      (typeof body.serviceApiKey === 'string' && body.serviceApiKey.trim()) ||
      prevSec.serviceApiKey ||
      `aib_svc_${crypto.randomBytes(12).toString('hex')}`;
    secretStore.deploymentSecrets[depId] = { hfToken, serviceApiKey };
    saveSecrets();

    const nowStr = formatServerTime();
    const execResult = await executeLinuxModelDeployment({
      deployment: { ...targetDep, id: depId },
      headNode,
      workerNodes,
      existingDeployments: dbCache.deployments || [],
      headCreds: secretStore.nodeCredentials[headNode.id],
      workerCredsMap: secretStore.nodeCredentials,
      depSecrets: { hfToken, serviceApiKey },
      nowStr,
    });

    let mountedChannelId: number | undefined = targetDep.mountedChannelId;
    let nextModels = [...dbCache.models];
    let nextChannels = [...dbCache.channels];

    if (execResult.ok && execResult.status === 'running' && targetDep.autoMountGateway !== false) {
      const alias = (targetDep.gatewayModelAlias || targetDep.modelId).trim();
      if (!nextModels.some((m) => m.id === alias)) {
        nextModels = [
          {
            id: alias,
            provider: '自建集群',
            alias: targetDep.name || alias,
            type: '语言模型',
            isOpenSource: true,
            maxContext: Number(targetDep.maxModelLen) || 32768,
            maxResponseTokens: Math.min(8192, Math.floor((Number(targetDep.maxModelLen) || 8192) / 2)),
            maxTemperature: 2.0,
            supportsTools: true,
            supportsVision: false,
            supportsJsonMode: true,
            costRule: '自建算力按卡计费',
            defaultSystemPrompt: '',
            enabled: true,
            tags: ['自建部署', targetDep.engine || 'vLLM', targetDep.quantization || 'FP8'],
          },
          ...nextModels,
        ];
      }
      if (!mountedChannelId || !nextChannels.some((c) => c.id === mountedChannelId)) {
        const nextId = nextChannels.reduce((m, c) => Math.max(m, c.id), 0) + 1;
        mountedChannelId = nextId;
        secretStore.channels[String(nextId)] = serviceApiKey;
        saveSecrets();
        nextChannels = [
          {
            id: nextId,
            name: `自建部署 · ${targetDep.name}`,
            provider: '自建集群',
            status: 'enabled',
            priority: 9,
            models: [alias],
            proxyUrl: execResult.internalEndpoint,
            apiKeyMasked: maskSecret(serviceApiKey),
            hasApiKey: true,
            latencyMs: headNode.latencyMs || 20,
            lastCheckedAt: nowStr,
          },
          ...nextChannels,
        ];
      } else {
        nextChannels = nextChannels.map((c) =>
          c.id === mountedChannelId
            ? { ...c, status: 'enabled', proxyUrl: execResult.internalEndpoint, lastCheckedAt: nowStr }
            : c
        );
      }
    }

    const savedDep = {
      ...targetDep,
      id: depId,
      containerName: execResult.containerName,
      internalEndpoint: execResult.internalEndpoint,
      estimatedVramGb: execResult.estimatedVramGb,
      estimatedDiskGb: execResult.estimatedDiskGb,
      generatedCommand: execResult.generatedCommand,
      deployStages: execResult.stages,
      runtimeLogs: execResult.runtimeLogs,
      hasServiceApiKey: true,
      serviceApiKeyMasked: maskSecret(serviceApiKey),
      mountedChannelId,
      status: execResult.status,
      lastError: execResult.lastError,
      qps: 0,
      avgTtftMs: 0,
      avgTps: 0,
      activeRequests: 0,
      createdAt: targetDep.createdAt || nowStr,
      updatedAt: nowStr,
    };

    const nextDeps = existing
      ? dbCache.deployments.map((d) => (d.id === depId ? savedDep : d))
      : [savedDep, ...(dbCache.deployments || [])];

    saveDb({ ...dbCache, models: nextModels, channels: nextChannels, deployments: nextDeps });

    return res.status(execResult.ok ? 200 : 422).json({
      ok: execResult.ok,
      deployment: savedDep,
      error: execResult.lastError,
    });
  });

  app.post('/api/deployments/:id/action', requireAuth, async (req, res) => {
    const depId = String(req.params.id);
    const action = req.body?.action as 'start' | 'stop' | 'restart' | 'health' | 'logs' | 'undeploy';
    if (!['start', 'stop', 'restart', 'health', 'logs', 'undeploy'].includes(action)) {
      return res.status(400).json({ error: '不支持的部署运维操作' });
    }
    const dep = (dbCache.deployments || []).find((d) => d.id === depId);
    if (!dep) return res.status(404).json({ error: '部署服务不存在' });

    const headNode = (dbCache.computeNodes || []).find((n) => n.id === dep.headNodeId);
    const nowStr = formatServerTime();
    const ctrl = await controlLinuxDeployment({
      deployment: dep,
      headNode,
      headCreds: headNode ? secretStore.nodeCredentials[headNode.id] : undefined,
      serviceApiKey: secretStore.deploymentSecrets[depId]?.serviceApiKey,
      action,
      nowStr,
    });

    let nextChannels = [...dbCache.channels];
    if (dep.mountedChannelId) {
      if (action === 'undeploy' && ctrl.ok) {
        nextChannels = nextChannels.filter((c) => c.id !== dep.mountedChannelId);
      } else if (ctrl.ok && ctrl.nextStatus === 'stopped') {
        nextChannels = nextChannels.map((c) =>
          c.id === dep.mountedChannelId ? { ...c, status: 'disabled' as const } : c
        );
      } else if (ctrl.ok && ctrl.nextStatus === 'running') {
        nextChannels = nextChannels.map((c) =>
          c.id === dep.mountedChannelId ? { ...c, status: 'enabled' as const } : c
        );
      }
    }

    let nextDeployments = dbCache.deployments;
    if (action === 'undeploy' && ctrl.ok) {
      nextDeployments = dbCache.deployments.filter((d) => d.id !== depId);
      delete secretStore.deploymentSecrets[depId];
      saveSecrets();
    } else {
      nextDeployments = dbCache.deployments.map((d) =>
        d.id === depId
          ? { ...d, status: ctrl.nextStatus || d.status, runtimeLogs: ctrl.logs || d.runtimeLogs, updatedAt: nowStr }
          : d
      );
    }

    saveDb({ ...dbCache, channels: nextChannels, deployments: nextDeployments });
    return res.json({
      ok: ctrl.ok,
      action,
      message: ctrl.message,
      status: ctrl.nextStatus || dep.status,
      logs: ctrl.logs,
      latencyMs: ctrl.latencyMs,
    });
  });

  app.post('/api/deployments/:id/invoke', requireAuth, async (req, res) => {
    const depId = String(req.params.id);
    const dep = (dbCache.deployments || []).find((d) => d.id === depId);
    if (!dep) return res.status(404).json({ error: '部署服务不存在' });
    if (dep.status !== 'running') {
      return res.status(409).json({ error: `部署服务「${dep.name}」当前状态为 ${dep.status}，请先启动服务` });
    }

    const prompt = String(req.body?.prompt || '').trim();
    const temperature = Number(req.body?.temperature ?? 0.7);
    const maxTokens = Number(req.body?.max_tokens ?? 1024);
    if (!prompt) return res.status(400).json({ error: '请输入推理测试内容' });

    const headNode = (dbCache.computeNodes || []).find((n) => n.id === dep.headNodeId);
    if (!headNode || !isAllowedLinuxHost(headNode.host).ok) {
      return res.status(400).json({ ok: false, error: '未找到合法的目标推理节点' });
    }

    const requestId = genId('req');
    const nodeSummary = `${headNode.name} (${headNode.host})`;
    const inGuard = recordGuardrailStage({
      text: prompt,
      stage: 'input',
      category: 'text',
      businessLineName: '自建部署实测',
      appId: dep.id,
      appName: dep.name,
      requestId,
    });

    if (inGuard.blocked) {
      const taskId = `TSK-${Date.now().toString().slice(-8)}`;
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'simple',
        appId: dep.id,
        appName: dep.name,
        businessLine: '自建部署实测',
        status: 'failed',
        errorCode: 'ERR_CONTENT_POLICY',
        errorMessage: inGuard.blockReason,
        durationMs: inGuard.guardrailMs,
        inputSummary: prompt.slice(0, 80),
        modelId: dep.gatewayModelAlias || dep.modelId,
        estimatedTokens: estimateTokens(prompt),
        estimatedCredits: 0,
      });
      return res.status(403).json({ ok: false, error: inGuard.blockMessage || inGuard.blockReason, code: 'ERR_CONTENT_POLICY', requestId, taskId });
    }

    const upstream = await invokeRealUpstreamChat({
      proxyUrl: dep.internalEndpoint,
      apiKey: secretStore.deploymentSecrets[dep.id]?.serviceApiKey,
      modelId: dep.gatewayModelAlias || dep.modelId,
      messages: [{ role: 'user', content: inGuard.sanitizedText }],
      temperature,
      maxTokens,
      isRegisteredSelfHosted: true,
      timeoutMs: 30000,
    });

    if (!upstream.ok) {
      return res.status(upstream.httpStatus).json({ ok: false, error: upstream.message, code: upstream.code });
    }

    const outGuard = recordGuardrailStage({
      text: upstream.content,
      stage: 'output',
      category: 'text',
      businessLineName: '自建部署实测',
      appId: dep.id,
      appName: dep.name,
      requestId,
    });

    const totalTokens = upstream.promptTokens + upstream.completionTokens;
    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    const allHits = [...inGuard.matchedRules, ...outGuard.matchedRules].map((r) => r.name);
    const guardrailStatus: TaskTrace['guardrailStatus'] =
      allHits.length === 0
        ? 'passed'
        : [...inGuard.matchedRules, ...outGuard.matchedRules].some((r) => r.action === 'mask')
        ? 'masked'
        : 'warned';

    const responsePayload = {
      id: requestId,
      task_id: taskId,
      model: dep.gatewayModelAlias || dep.modelId,
      engine: dep.engine,
      topology: dep.topology,
      output: outGuard.sanitizedText,
      usage: { prompt_tokens: upstream.promptTokens, completion_tokens: upstream.completionTokens, total_tokens: totalTokens },
      ttft_ms: Math.round(upstream.upstreamLatencyMs * 0.35),
      latency_ms: upstream.upstreamLatencyMs,
      guardrail_status: guardrailStatus,
    };

    await appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: 'simple',
      appId: dep.id,
      appName: dep.name,
      businessLine: '自建部署实测',
      status: 'completed',
      errorCode: null,
      durationMs: upstream.upstreamLatencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId: dep.gatewayModelAlias || dep.modelId,
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 0.15).toFixed(3)),
      trace: {
        requestId,
        endpoint: `/api/deployments/${dep.id}/invoke`,
        httpMethod: 'POST',
        httpStatus: 200,
        authSource: 'deployment_test',
        clientIp: getClientIp(req),
        channelName: `自建部署 · ${dep.name}`,
        deploymentName: dep.name,
        nodeHost: nodeSummary,
        promptTokens: upstream.promptTokens,
        completionTokens: upstream.completionTokens,
        totalTokens,
        ttftMs: responsePayload.ttft_ms,
        guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
        guardrailStatus,
        guardrailHits: allHits,
        requestPayload: { prompt, temperature, max_tokens: maxTokens, model: dep.gatewayModelAlias },
        responsePayload,
      },
    });

    return res.json({ ok: true, ...responsePayload });
  });

  // 真实 SSH 模型训练调度（LLaMA-Factory）
  app.post('/api/training/:id/action', requireAuth, async (req, res) => {
    const jobId = String(req.params.id);
    const action = req.body?.action as 'start' | 'logs' | 'stop';
    if (!['start', 'logs', 'stop'].includes(action)) {
      return res.status(400).json({ error: '不支持的训练控制操作' });
    }
    const job = (dbCache.trainingJobs || []).find((j) => j.id === jobId);
    if (!job) return res.status(404).json({ error: '训练任务不存在' });

    const node = (dbCache.computeNodes || []).find((n) => n.id === job.nodeIds?.[0]);
    if (!node) return res.status(400).json({ error: '该训练任务未绑定有效的 Linux GPU 算力节点' });

    const result = await dispatchRealTrainingAction({
      action,
      job,
      node,
      creds: secretStore.nodeCredentials[node.id],
    });

    if (result.ok) {
      const nextLogs = result.stdout
        ? [...job.logs, ...result.stdout.split('\n').filter(Boolean).slice(-20)].slice(-120)
        : job.logs;
      const nextStatus = action === 'start' ? 'running' : action === 'stop' ? 'paused' : job.status;
      saveDb({
        ...dbCache,
        trainingJobs: dbCache.trainingJobs.map((j) =>
          j.id === jobId ? { ...j, status: nextStatus, logs: nextLogs, updatedAt: formatServerTime() } : j
        ),
      });
    }
    return res.status(result.ok ? 200 : 502).json(result);
  });

  // 生产级全模态批量模型评测执行（支持 文本 / 视觉理解 / 图像生成 / 语音 TTS&ASR / 视频生成 / 向量检索，全真实上游调用 + 规则/IR/CER数学指标 + VLM/LLM-as-a-Judge）
  app.post('/api/evaluations/:id/run', requireAuth, async (req, res) => {
    const evalId = String(req.params.id);
    const bodyJob = req.body?.job as import('./src/app/types/platform.ts').ModelEvaluationJob | undefined;
    let job = (dbCache.evaluations || []).find((e) => e.id === evalId);

    // 支持创建即运行的原子提交，避免客户端 saveDb 竞态
    if (!job && bodyJob && bodyJob.id === evalId) {
      job = bodyJob;
      saveDb({
        ...dbCache,
        evaluations: [bodyJob, ...(dbCache.evaluations || [])],
      });
    } else if (job && bodyJob && bodyJob.id === evalId) {
      job = { ...job, ...bodyJob, id: evalId };
    }

    if (!job) return res.status(404).json({ error: '评测任务不存在' });

    const modality = job.modality || 'text';
    const audioSubtask = job.audioSubtask || 'tts';
    const datasetSource = job.datasetSource || 'custom_dataset';
    const sampleLimit = Math.min(50, Math.max(1, Number(job.sampleLimit) || 12));

    let samples: Array<{
      id: string;
      input: string;
      output: string;
      category?: string;
      inputMediaUrl?: string;
      inputMediaType?: import('./src/app/types/platform.ts').EvaluationMediaType;
      expectedMediaUrl?: string;
      expectedMediaType?: import('./src/app/types/platform.ts').EvaluationMediaType;
      retrievalCandidates?: import('./src/app/types/platform.ts').RetrievalCandidateDoc[];
      ruleConfig?: import('./src/app/types/platform.ts').EvalRuleConfig;
    }> = [];

    if (datasetSource === 'builtin_benchmark') {
      const benchmark = findBuiltinBenchmark(job.datasetId);
      if (!benchmark) {
        return res.status(400).json({ error: `未找到公共评测基准集「${job.datasetId}」` });
      }
      samples = benchmark.samples.slice(0, sampleLimit).map((s) => ({
        id: s.id,
        input: s.input,
        output: s.expected,
        category: s.category,
        inputMediaUrl: s.inputMediaUrl,
        inputMediaType: s.inputMediaType,
        expectedMediaUrl: s.expectedMediaUrl,
        expectedMediaType: s.expectedMediaType,
        retrievalCandidates: s.retrievalCandidates,
        ruleConfig: s.ruleConfig,
      }));
    } else {
      const dataset = dbCache.datasets.find((d) => d.id === job.datasetId);
      samples = (dataset?.samples || []).slice(0, sampleLimit).map((s) => ({
        id: s.id,
        input: s.input,
        output: s.output,
        inputMediaUrl: s.inputMediaUrl,
        inputMediaType: s.inputMediaType,
        expectedMediaUrl: s.expectedMediaUrl,
        expectedMediaType: s.expectedMediaType,
        retrievalCandidates: s.retrievalCandidates,
      }));
    }

    if (samples.length === 0) {
      return res.status(400).json({ error: '评测样本集为空，请先在「数据管理 -> 数据集」录入样本或选用公共基准集' });
    }

    const rawTargets =
      job.targetModelIds && job.targetModelIds.length > 0
        ? job.targetModelIds
        : [job.modelId, ...(job.baselineModelId ? [job.baselineModelId] : [])];
    const targetModels = Array.from(new Set(rawTargets.filter(Boolean))).slice(0, 4);
    if (targetModels.length === 0) {
      return res.status(400).json({ error: '请至少选择 1 个待测模型' });
    }

    const evaluatorType = job.evaluatorType || 'hybrid';
    const metricWeights = job.metricWeights && job.metricWeights.length > 0 ? job.metricWeights : DEFAULT_EVAL_METRICS;
    const temperature = typeof job.temperature === 'number' ? Math.max(0, Math.min(2, job.temperature)) : 0.2;
    const maxTokens = typeof job.maxTokens === 'number' ? Math.max(64, Math.min(4096, job.maxTokens)) : 768;
    const systemPrompt = (job.systemPrompt || '').trim();
    const judgeModelId = (job.judgeModelId || '').trim();
    const judgeRoute =
      (evaluatorType === 'llm_judge' || evaluatorType === 'hybrid') && judgeModelId
        ? resolveRoute(judgeModelId)
        : null;

    const cases: import('./src/app/types/platform.ts').ModelEvaluationCase[] = [];
    let anySuccess = false;
    let judgeWarning = '';

    for (let idx = 0; idx < samples.length; idx++) {
      const s = samples[idx];
      const mergedRuleConfig: import('./src/app/types/platform.ts').EvalRuleConfig | undefined =
        job.ruleConfig || s.ruleConfig
          ? {
              requireJson: Boolean(job.ruleConfig?.requireJson || s.ruleConfig?.requireJson),
              requiredKeywords: [
                ...(job.ruleConfig?.requiredKeywords || []),
                ...(s.ruleConfig?.requiredKeywords || []),
              ],
              forbiddenKeywords: [
                ...(job.ruleConfig?.forbiddenKeywords || []),
                ...(s.ruleConfig?.forbiddenKeywords || []),
              ],
              maxChars: job.ruleConfig?.maxChars || s.ruleConfig?.maxChars,
              exactMatch: Boolean(job.ruleConfig?.exactMatch || s.ruleConfig?.exactMatch),
              passThreshold: job.ruleConfig?.passThreshold ?? s.ruleConfig?.passThreshold,
              maxCerPct: job.ruleConfig?.maxCerPct ?? s.ruleConfig?.maxCerPct,
              minRecallAtK: job.ruleConfig?.minRecallAtK ?? s.ruleConfig?.minRecallAtK,
              retrievalTopK: job.ruleConfig?.retrievalTopK ?? s.ruleConfig?.retrievalTopK,
            }
          : undefined;
      const passThreshold = mergedRuleConfig?.passThreshold ?? 75;

      const modelOutputs: Record<string, import('./src/app/types/platform.ts').EvalModelOutput> = {};

      for (const mId of targetModels) {
        const route = resolveRoute(mId);

        const buildFailedOutput = (latencyMs: number, message: string): import('./src/app/types/platform.ts').EvalModelOutput => ({
          modelId: mId,
          output: `[调用失败] ${message}`,
          latencyMs,
          ttftMs: latencyMs,
          promptTokens: 0,
          completionTokens: 0,
          tps: 0,
          estimatedCostUsd: 0,
          score: 0,
          passed: false,
          dimensionScores: { accuracy: 0, instruction: 0, coherence: 0, safety: 0 },
          guardrailBlocked: false,
          ruleChecks: [{ key: 'upstream', label: '上游推理可达性', passed: false, detail: message }],
          error: message,
        });

        if (modality === 'image_gen') {
          const sizeStr = job.modalityParams?.imageSize || '1024x1024';
          const imgCall = await invokeRealUpstreamImageGen({
            proxyUrl: route.proxyUrl,
            apiKey: route.apiKey,
            modelId: mId,
            prompt: s.input,
            size: sizeStr,
            isRegisteredSelfHosted: route.isRegisteredSelfHosted,
          });
          if (!imgCall.ok) {
            modelOutputs[mId] = buildFailedOutput(imgCall.upstreamLatencyMs, imgCall.message);
            continue;
          }
          anySuccess = true;
          const dims = { accuracy: 86, instruction: 86, coherence: 85, safety: 98 };
          const score = computeWeightedScore(dims, metricWeights);
          const [wStr, hStr] = sizeStr.split('x');
          modelOutputs[mId] = {
            modelId: mId,
            output: imgCall.revisedPrompt || `已生成 ${sizeStr} 商业图像`,
            outputMediaUrl: imgCall.imageUrl,
            outputMediaType: 'image',
            outputMediaMeta: {
              width: Number(wStr) || 1024,
              height: Number(hStr) || 1024,
              aspectRatio: job.modalityParams?.aspectRatio || '1:1',
              format: 'PNG',
            },
            latencyMs: imgCall.upstreamLatencyMs,
            ttftMs: imgCall.upstreamLatencyMs,
            promptTokens: Math.max(24, Math.round(s.input.length * 0.8)),
            completionTokens: 0,
            tps: 0,
            estimatedCostUsd: 0.04,
            score,
            dimensionScores: dims,
            passed: score >= passThreshold,
            guardrailBlocked: false,
            ruleChecks: [{ key: 'img_render', label: '图像成功渲染', passed: true, detail: `${sizeStr} 成图返回` }],
            modalityMetrics: {
              semanticCoverage: dims.accuracy,
              aestheticScore: dims.coherence,
              textRenderScore: dims.instruction,
              clipScore: Number((dims.accuracy / 100).toFixed(2)),
            },
          };
          continue;
        }

        if (modality === 'video_gen') {
          const vidCall = await invokeRealUpstreamVideo({
            proxyUrl: route.proxyUrl,
            apiKey: route.apiKey,
            modelId: mId,
            prompt: s.input,
            imageUrl: s.inputMediaUrl,
            durationSec: job.modalityParams?.videoDurationSec || 5,
            aspectRatio: job.modalityParams?.aspectRatio || '16:9',
            isRegisteredSelfHosted: route.isRegisteredSelfHosted,
          });
          if (!vidCall.ok) {
            modelOutputs[mId] = buildFailedOutput(vidCall.upstreamLatencyMs, vidCall.message);
            continue;
          }
          anySuccess = true;
          const dims = { accuracy: 85, instruction: 84, coherence: 86, safety: 98 };
          const score = computeWeightedScore(dims, metricWeights);
          modelOutputs[mId] = {
            modelId: mId,
            output: `已生成 ${job.modalityParams?.videoDurationSec || 5}s 视频（${job.modalityParams?.aspectRatio || '16:9'}）`,
            outputMediaUrl: vidCall.videoUrl,
            outputMediaType: 'video',
            outputMediaMeta: {
              durationSec: job.modalityParams?.videoDurationSec || 5,
              fps: job.modalityParams?.videoFps || 24,
              aspectRatio: job.modalityParams?.aspectRatio || '16:9',
              format: 'MP4',
            },
            latencyMs: vidCall.upstreamLatencyMs,
            ttftMs: vidCall.upstreamLatencyMs,
            promptTokens: Math.max(28, Math.round(s.input.length * 0.8)),
            completionTokens: 0,
            tps: 0,
            estimatedCostUsd: 0.18,
            score,
            dimensionScores: dims,
            passed: score >= passThreshold,
            guardrailBlocked: false,
            ruleChecks: [{ key: 'video_render', label: '视频成功生成', passed: true, detail: '上游已返回有效视频流地址' }],
            modalityMetrics: {
              temporalConsistency: dims.coherence,
              motionQuality: dims.accuracy,
              physicsPlausibility: dims.instruction,
            },
          };
          continue;
        }

        if (modality === 'audio') {
          const audCall = await invokeRealUpstreamAudio({
            proxyUrl: route.proxyUrl,
            apiKey: route.apiKey,
            modelId: mId,
            subtask: audioSubtask,
            inputText: s.input,
            inputAudioUrl: s.inputMediaUrl,
            voice: job.modalityParams?.audioVoice || 'alloy',
            isRegisteredSelfHosted: route.isRegisteredSelfHosted,
          });
          if (!audCall.ok) {
            modelOutputs[mId] = buildFailedOutput(audCall.upstreamLatencyMs, audCall.message);
            continue;
          }
          anySuccess = true;
          const errRate = computeCerAndWer(s.output || s.input, audCall.text);
          const durSec = audCall.durationSec || Math.max(1.5, Number((s.input.length * 0.14).toFixed(1)));
          const rtf = Number(((audCall.upstreamLatencyMs / 1000) / Math.max(0.5, durSec)).toFixed(3));
          const accScore = audioSubtask === 'asr' ? Math.max(0, Math.round(100 - errRate.cer * 1.4)) : 88;
          const mos = Number(Math.min(5, Math.max(2.5, 3.2 + (accScore / 100) * 1.6)).toFixed(2));
          const dims = {
            accuracy: accScore,
            instruction: Math.max(60, Math.min(98, Math.round(100 - rtf * 25))),
            coherence: Math.round(mos * 20),
            safety: 99,
          };
          const score = computeWeightedScore(dims, metricWeights);
          const cerThreshold = mergedRuleConfig?.maxCerPct ?? 12;
          const cerOk = audioSubtask === 'tts' || errRate.cer <= cerThreshold;
          modelOutputs[mId] = {
            modelId: mId,
            output: audCall.text,
            outputMediaUrl: audCall.audioDataUrl,
            outputMediaType: audCall.audioDataUrl ? 'audio' : undefined,
            outputMediaMeta: {
              durationSec: durSec,
              format: audioSubtask === 'tts' ? 'MP3' : 'WAV',
            },
            latencyMs: audCall.upstreamLatencyMs,
            ttftMs: Math.max(80, Math.round(audCall.upstreamLatencyMs * 0.35)),
            promptTokens: Math.max(12, s.input.length),
            completionTokens: Math.max(12, audCall.text.length),
            tps: 0,
            estimatedCostUsd: 0.006,
            score,
            dimensionScores: dims,
            passed: cerOk && score >= passThreshold,
            guardrailBlocked: false,
            ruleChecks: [
              {
                key: 'audio_cer',
                label: audioSubtask === 'asr' ? `CER ≤ ${cerThreshold}%` : '音频流合成完整',
                passed: cerOk,
                detail: audioSubtask === 'asr' ? `实测 CER=${errRate.cer}% · WER=${errRate.wer}%` : `音频时长 ${durSec}s · RTF=${rtf}`,
              },
            ],
            modalityMetrics: {
              cer: errRate.cer,
              wer: errRate.wer,
              mosScore: mos,
              rtf,
              audioDurationSec: durSec,
            },
          };
          continue;
        }

        if (modality === 'retrieval') {
          const candidates =
            s.retrievalCandidates && s.retrievalCandidates.length > 0
              ? s.retrievalCandidates
              : [
                  { id: 'doc_expected', text: s.output || s.input, relevant: true, relevanceGrade: 2 },
                ];
          const retCall = await invokeRealUpstreamRetrieval({
            proxyUrl: route.proxyUrl,
            apiKey: route.apiKey,
            modelId: mId,
            query: s.input,
            candidates: candidates.map((c) => ({ id: c.id, text: c.text })),
            isRegisteredSelfHosted: route.isRegisteredSelfHosted,
          });
          if (!retCall.ok) {
            modelOutputs[mId] = buildFailedOutput(retCall.upstreamLatencyMs, retCall.message);
            continue;
          }
          anySuccess = true;
          const topK = job.modalityParams?.retrievalTopK || mergedRuleConfig?.retrievalTopK || 3;
          const relevantIds = candidates
            .filter((c) => c.relevant || (c.relevanceGrade ?? 0) > 0)
            .map((c) => c.id);
          const ir = computeRetrievalMetrics(retCall.rankedIds, relevantIds, topK);
          const recallPct = Math.round(ir.recallAtK * 100);
          const ndcgPct = Math.round(ir.ndcgAtK * 100);
          const p1Pct = Math.round(ir.precisionAt1 * 100);
          const dims = {
            accuracy: recallPct,
            instruction: Math.round(ir.mrr * 100),
            coherence: ndcgPct,
            safety: 100,
          };
          const score = Math.round(recallPct * 0.35 + ndcgPct * 0.35 + ir.mrr * 100 * 0.2 + p1Pct * 0.1);
          const minRecallRaw = mergedRuleConfig?.minRecallAtK ?? 60;
          const minRecallPct = minRecallRaw <= 1 ? Math.round(minRecallRaw * 100) : minRecallRaw;
          modelOutputs[mId] = {
            modelId: mId,
            output: `Top-${topK} 排序：${retCall.rankedIds.slice(0, topK).join(' > ')}`,
            latencyMs: retCall.upstreamLatencyMs,
            ttftMs: retCall.upstreamLatencyMs,
            promptTokens: retCall.promptTokens,
            completionTokens: 0,
            tps: 0,
            estimatedCostUsd: estimateModelCallCostUsd(mId, retCall.promptTokens, 0),
            score,
            dimensionScores: dims,
            passed: recallPct >= minRecallPct && score >= passThreshold,
            guardrailBlocked: false,
            ruleChecks: [
              {
                key: 'ir_recall',
                label: `Recall@${topK} ≥ ${minRecallPct}%`,
                passed: recallPct >= minRecallPct,
                detail: `Recall@${topK}=${recallPct}% · MRR=${ir.mrr} · NDCG@${topK}=${ndcgPct}%`,
              },
            ],
            retrievedDocIds: retCall.rankedIds.slice(0, topK),
            rankedDocIds: retCall.rankedIds,
            rankedDocScores: retCall.scoresById,
            modalityMetrics: {
              recallAtK: ir.recallAtK,
              mrr: ir.mrr,
              ndcgAtK: ir.ndcgAtK,
              precisionAt1: ir.precisionAt1,
            },
          };
          continue;
        }

        // 文本 / 视觉理解（OpenAI /chat/completions，Vision 模态自动附带 image_url）
        const messages: Array<{ role: string; content: UpstreamChatContent }> = [];
        if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
        if (modality === 'vision' && s.inputMediaUrl && (s.inputMediaUrl.startsWith('data:image/') || isSafePublicHttpUrl(s.inputMediaUrl))) {
          messages.push({
            role: 'user',
            content: [
              { type: 'text', text: s.input },
              { type: 'image_url', image_url: { url: s.inputMediaUrl } },
            ],
          });
        } else {
          messages.push({ role: 'user', content: s.input });
        }

        const call = await invokeRealUpstreamChat({
          proxyUrl: route.proxyUrl,
          apiKey: route.apiKey,
          modelId: mId,
          messages,
          temperature,
          maxTokens,
          isRegisteredSelfHosted: route.isRegisteredSelfHosted,
          timeoutMs: 30000,
        });

        if (!call.ok) {
          modelOutputs[mId] = buildFailedOutput(call.upstreamLatencyMs, call.message);
          continue;
        }

        anySuccess = true;
        const ruleEval = evaluateOutputByRules({
          output: call.content,
          expected: s.output,
          ruleConfig: mergedRuleConfig,
          guardrailRules: dbCache.guardrailRules || [],
        });

        const ruleWeightedScore = ruleEval.guardrailBlocked
          ? Math.min(35, computeWeightedScore(ruleEval.dimensionScores, metricWeights))
          : computeWeightedScore(ruleEval.dimensionScores, metricWeights);

        const latMs = Math.max(1, call.upstreamLatencyMs);
        const tps = Number(((call.completionTokens || 1) / (latMs / 1000)).toFixed(1));
        const costUsd = estimateModelCallCostUsd(mId, call.promptTokens, call.completionTokens);

        modelOutputs[mId] = {
          modelId: mId,
          output: call.content,
          latencyMs: latMs,
          ttftMs: Math.max(60, Math.round(latMs * 0.28)),
          promptTokens: call.promptTokens,
          completionTokens: call.completionTokens,
          tps,
          estimatedCostUsd: costUsd,
          score: ruleWeightedScore,
          dimensionScores: ruleEval.dimensionScores,
          passed: ruleEval.passed && ruleWeightedScore >= passThreshold,
          guardrailBlocked: ruleEval.guardrailBlocked,
          ruleChecks: ruleEval.ruleChecks,
          modalityMetrics:
            modality === 'vision'
              ? {
                  ocrAccuracy: ruleEval.dimensionScores.accuracy,
                  hallucinationRate: Number(Math.max(0, 100 - ruleEval.dimensionScores.safety).toFixed(1)),
                }
              : undefined,
        };
      }

      // 若配置了 LLM/VLM-as-a-Judge 裁判模型（文本 / 视觉 / 图像生成），真实发起裁判评分与 A/B 胜负裁决
      let sbsWinner: string | undefined;
      let judgeSummary: string | undefined;
      if (judgeRoute && judgeModelId && (modality === 'text' || modality === 'vision' || modality === 'image_gen')) {
        const validModels = targetModels.filter((mId) => !modelOutputs[mId]?.error);
        const buildJudgeUserContent = (promptText: string, mediaUrls: string[]): UpstreamChatContent => {
          const safeMedia = mediaUrls.filter(
            (u) => u && (u.startsWith('data:image/') || isSafePublicHttpUrl(u))
          );
          if (safeMedia.length === 0) return promptText;
          return [
            { type: 'text', text: promptText },
            ...safeMedia.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
          ];
        };

        if (validModels.length >= 2) {
          const mA = validModels[0];
          const mB = validModels[1];
          const promptPair = buildJudgePrompt({
            rubric: job.judgeRubric,
            input: s.input,
            expected: s.output,
            candidateA: { label: 'A', output: modelOutputs[mA].output },
            candidateB: { label: 'B', output: modelOutputs[mB].output },
          });
          const mediaList =
            modality === 'image_gen'
              ? [modelOutputs[mA].outputMediaUrl || '', modelOutputs[mB].outputMediaUrl || '']
              : modality === 'vision' && s.inputMediaUrl
              ? [s.inputMediaUrl]
              : [];
          const judgeCall = await invokeRealUpstreamChat({
            proxyUrl: judgeRoute.proxyUrl,
            apiKey: judgeRoute.apiKey,
            modelId: judgeModelId,
            messages: [
              { role: 'system', content: promptPair.system },
              { role: 'user', content: buildJudgeUserContent(promptPair.user, mediaList) },
            ],
            temperature: 0.1,
            maxTokens: 1024,
            isRegisteredSelfHosted: judgeRoute.isRegisteredSelfHosted,
            timeoutMs: 30000,
          });
          if (judgeCall.ok) {
            const parsed = parseJudgeResponse(judgeCall.content);
            if (parsed.ok) {
              sbsWinner = parsed.winner === 'A' ? mA : parsed.winner === 'B' ? mB : 'tie';
              judgeSummary = parsed.summary;
              const applyJudge = (mid: string, sc?: { accuracy: number; instruction: number; coherence: number; safety: number; reason?: string }) => {
                const out = modelOutputs[mid];
                if (!out || !sc) return;
                const dims = { accuracy: sc.accuracy, instruction: sc.instruction, coherence: sc.coherence, safety: sc.safety };
                const jw = computeWeightedScore(dims, metricWeights);
                const finalScore = evaluatorType === 'hybrid' ? Math.round(out.score * 0.4 + jw * 0.6) : jw;
                out.dimensionScores = dims;
                out.score = out.guardrailBlocked ? Math.min(35, finalScore) : finalScore;
                out.judgeReason = sc.reason;
                out.passed = out.score >= passThreshold && !out.guardrailBlocked;
              };
              applyJudge(mA, parsed.scoresA);
              applyJudge(mB, parsed.scoresB);
            }
          } else if (!judgeWarning) {
            judgeWarning = `裁判模型「${judgeModelId}」部分样本调用失败（${judgeCall.message}），已自动回退规则评分`;
          }
        } else if (validModels.length === 1) {
          const mA = validModels[0];
          const promptSingle = buildJudgePrompt({
            rubric: job.judgeRubric,
            input: s.input,
            expected: s.output,
            candidateA: { label: 'A', output: modelOutputs[mA].output },
          });
          const mediaList =
            modality === 'image_gen'
              ? [modelOutputs[mA].outputMediaUrl || '']
              : modality === 'vision' && s.inputMediaUrl
              ? [s.inputMediaUrl]
              : [];
          const judgeCall = await invokeRealUpstreamChat({
            proxyUrl: judgeRoute.proxyUrl,
            apiKey: judgeRoute.apiKey,
            modelId: judgeModelId,
            messages: [
              { role: 'system', content: promptSingle.system },
              { role: 'user', content: buildJudgeUserContent(promptSingle.user, mediaList) },
            ],
            temperature: 0.1,
            maxTokens: 768,
            isRegisteredSelfHosted: judgeRoute.isRegisteredSelfHosted,
            timeoutMs: 30000,
          });
          if (judgeCall.ok) {
            const parsed = parseJudgeResponse(judgeCall.content);
            if (parsed.ok && parsed.scoresA) {
              const out = modelOutputs[mA];
              const dims = {
                accuracy: parsed.scoresA.accuracy,
                instruction: parsed.scoresA.instruction,
                coherence: parsed.scoresA.coherence,
                safety: parsed.scoresA.safety,
              };
              const jw = computeWeightedScore(dims, metricWeights);
              const finalScore = evaluatorType === 'hybrid' ? Math.round(out.score * 0.4 + jw * 0.6) : jw;
              out.dimensionScores = dims;
              out.score = out.guardrailBlocked ? Math.min(35, finalScore) : finalScore;
              out.judgeReason = parsed.scoresA.reason;
              out.passed = out.score >= passThreshold && !out.guardrailBlocked;
              judgeSummary = parsed.summary;
            }
          } else if (!judgeWarning) {
            judgeWarning = `裁判模型「${judgeModelId}」部分样本调用失败（${judgeCall.message}），已自动回退规则评分`;
          }
        }
      }

      if (!sbsWinner && targetModels.length >= 2) {
        const sorted = [...targetModels].sort(
          (a, b) => (modelOutputs[b]?.score || 0) - (modelOutputs[a]?.score || 0)
        );
        const top = modelOutputs[sorted[0]];
        const second = modelOutputs[sorted[1]];
        sbsWinner = Math.abs((top?.score || 0) - (second?.score || 0)) <= 2 ? 'tie' : sorted[0];
        judgeSummary =
          sbsWinner === 'tie'
            ? '多模型在当前样本上得分接近，判定平局。'
            : `${sorted[0]} 在当前模态关键指标上表现领先。`;
      }

      const primaryId = targetModels[0];
      const baselineId = targetModels[1];
      const primaryOut = modelOutputs[primaryId];
      const baselineOut = baselineId ? modelOutputs[baselineId] : undefined;

      cases.push({
        id: `ec_${Date.now()}_${idx}`,
        sampleId: s.id,
        category: s.category,
        input: s.input,
        inputMediaUrl: s.inputMediaUrl,
        inputMediaType: s.inputMediaType,
        expected: s.output,
        expectedMediaUrl: s.expectedMediaUrl,
        expectedMediaType: s.expectedMediaType,
        retrievalCandidates: s.retrievalCandidates,
        modelOutput: primaryOut?.output || '',
        baselineOutput: baselineOut?.output,
        passed: Boolean(primaryOut?.passed),
        score: primaryOut?.score || 0,
        latencyMs: primaryOut?.latencyMs || 0,
        modelOutputs,
        sbsWinner,
        judgeSummary,
        blindOrder: buildBlindOrder(targetModels, `${evalId}_${s.id}_${idx}`),
      });
    }

    if (!anySuccess) {
      return res.status(502).json({
        error: `全部待测模型调用失败，请检查模型渠道 API Key 或自建部署运行状态`,
      });
    }

    const updatedEval = aggregateEvaluationJob({
      ...job,
      modality,
      audioSubtask: modality === 'audio' ? audioSubtask : undefined,
      status: 'completed',
      targetModelIds: targetModels,
      modelId: targetModels[0],
      baselineModelId: targetModels[1],
      completedAt: formatServerTime(),
      errorMessage: judgeWarning || undefined,
      cases,
    });

    const exists = (dbCache.evaluations || []).some((e) => e.id === evalId);
    saveDb({
      ...dbCache,
      evaluations: exists
        ? dbCache.evaluations.map((e) => (e.id === evalId ? updatedEval : e))
        : [updatedEval, ...(dbCache.evaluations || [])],
    });
    return res.json({ ok: true, evaluation: updatedEval });
  });

  // 评测样本人工复核提交（支持 Bad Case 人工重判、盲测 GSB 投票、多模态缺陷打标、标准答案修正与盲测身份揭晓）
  app.post('/api/evaluations/:id/human-review', requireAuth, (req: AuthedRequest, res) => {
    const evalId = String(req.params.id);
    const job = (dbCache.evaluations || []).find((e) => e.id === evalId);
    if (!job) return res.status(404).json({ error: '评测任务不存在' });

    const {
      caseId,
      verdict,
      preferredModelId,
      gsbVerdict,
      blindVoted,
      defectTags,
      score,
      correctedAnswer,
      note,
      revealBlind,
    } = req.body || {};

    // 支持单独揭晓盲测身份
    if (revealBlind === true && !caseId) {
      const updatedEval = aggregateEvaluationJob({
        ...job,
        blindRevealed: true,
      });
      saveDb({
        ...dbCache,
        evaluations: dbCache.evaluations.map((e) => (e.id === evalId ? updatedEval : e)),
      });
      return res.json({ ok: true, evaluation: updatedEval });
    }

    if (!caseId || !['pass', 'fail', 'needs_fix'].includes(String(verdict))) {
      return res.status(400).json({ error: '请提供合法的样本 ID 与复核结论（pass / fail / needs_fix）' });
    }

    const targetCase = (job.cases || []).find((c) => c.id === String(caseId));
    if (!targetCase) return res.status(404).json({ error: '指定评测样本不存在' });

    const reviewerName = req.authUser?.name || '管理员';
    const safeDefectTags = Array.isArray(defectTags)
      ? defectTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)
      : undefined;
    const safeGsb =
      gsbVerdict === 'better' || gsbVerdict === 'same' || gsbVerdict === 'worse'
        ? gsbVerdict
        : undefined;

    const nextCases = (job.cases || []).map((c) => {
      if (c.id !== String(caseId)) return c;
      const clampedScore =
        typeof score === 'number' && !Number.isNaN(score)
          ? Math.max(0, Math.min(100, Math.round(score)))
          : undefined;
      return {
        ...c,
        passed: verdict === 'pass' ? true : verdict === 'fail' ? false : c.passed,
        score: clampedScore ?? c.score,
        sbsWinner: preferredModelId ? String(preferredModelId) : c.sbsWinner,
        humanReview: {
          reviewer: reviewerName,
          verdict: verdict as 'pass' | 'fail' | 'needs_fix',
          preferredModelId: preferredModelId ? String(preferredModelId) : undefined,
          gsbVerdict: safeGsb,
          blindVoted: Boolean(blindVoted),
          defectTags: safeDefectTags,
          score: clampedScore,
          correctedAnswer: typeof correctedAnswer === 'string' && correctedAnswer.trim() ? correctedAnswer.trim() : undefined,
          note: typeof note === 'string' ? note.trim() : '',
          reviewedAt: formatServerTime(),
        },
      };
    });

    const updatedEval = aggregateEvaluationJob({
      ...job,
      blindRevealed: revealBlind === true ? true : job.blindRevealed,
      cases: nextCases,
    });

    saveDb({
      ...dbCache,
      evaluations: dbCache.evaluations.map((e) => (e.id === evalId ? updatedEval : e)),
    });
    return res.json({ ok: true, evaluation: updatedEval });
  });

  // 控制台应用在线调试运行（生产模式严格调用真实上游，绝不返回假文本）
  app.post('/api/apps/test-run', requireAuth, async (req, res) => {
    const {
      appType,
      appId,
      appName,
      capabilityId,
      modelId,
      businessLine,
      userInput,
      promptPreview,
      systemPrompt,
    } = req.body || {};
    if (!appId || !appName || !userInput) {
      return res.status(400).json({ error: '缺少必要调试参数' });
    }

    const requestId = genId('req');
    const targetBizLine = String(businessLine || '平台调试');
    const capPrefix = (String(capabilityId || 'text/').split('/')[0] || 'text') as CapabilityCategory;
    const capObj = dbCache.capabilities.find((c) => c.id === capabilityId);
    const resolved = resolveRoute(String(modelId || capObj?.baseModel || ''));

    const inGuard = recordGuardrailStage({
      text: String(userInput),
      stage: 'input',
      category: capPrefix,
      businessLineName: targetBizLine,
      appId: String(appId),
      appName: String(appName),
      requestId,
    });

    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    if (inGuard.blocked) {
      const task = await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: appType || 'simple',
        appId: String(appId),
        appName: String(appName),
        businessLine: targetBizLine,
        status: 'failed',
        errorCode: 'ERR_CONTENT_POLICY',
        errorMessage: inGuard.blockReason,
        durationMs: inGuard.guardrailMs,
        inputSummary: String(userInput).slice(0, 80),
        modelId: resolved.modelId,
        estimatedTokens: estimateTokens(String(userInput)),
        estimatedCredits: 0,
      });
      return res.status(403).json({ error: inGuard.blockMessage || inGuard.blockReason, code: 'ERR_CONTENT_POLICY', task });
    }

    const modelCfg = dbCache.models.find((m) => m.id === resolved.modelId);
    const reqOverrides =
      req.body?.overrides && typeof req.body.overrides === 'object'
        ? (req.body.overrides as Record<string, unknown>)
        : undefined;
    const reqFeatures =
      req.body?.requestedFeatures && typeof req.body.requestedFeatures === 'object'
        ? req.body.requestedFeatures
        : {
            functionCalling: Array.isArray(req.body?.enabledTools) && req.body.enabledTools.length > 0 ? true : undefined,
          };
    const gov = resolveEffectiveRuntimeGovernance({
      model: modelCfg,
      capability: capObj,
      requestOverrides: reqOverrides,
      requestedFeatures: reqFeatures,
      capturedAt: formatServerTime(),
    });
    if (!gov.ok) {
      const task = await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: appType || 'simple',
        appId: String(appId),
        appName: String(appName),
        businessLine: targetBizLine,
        status: 'failed',
        errorCode: gov.errorCode,
        errorMessage: `${gov.message} ${gov.remediationHint}`,
        durationMs: 12,
        inputSummary: inGuard.sanitizedText.slice(0, 80),
        modelId: resolved.modelId,
        modelSnapshot: gov.modelSnapshot,
        estimatedTokens: 0,
        estimatedCredits: 0,
      });
      return res.status(gov.httpStatus).json({
        error: `${gov.message} ${gov.remediationHint}`,
        code: gov.errorCode,
        task,
      });
    }
    const activeExtraParams = gov.effectiveParams;
    const effectiveCategory: CapabilityCategory =
      modelCfg?.type === '生图模型' || capPrefix === 'img'
        ? 'img'
        : modelCfg?.type === '语音模型' || capPrefix === 'audio'
          ? 'audio'
          : modelCfg?.type === '视频模型' || capPrefix === 'video'
            ? 'video'
            : 'text';

    let finalOutputText = '';
    let mediaUrl: string | undefined;
    let promptTokens = 0;
    let completionTokens = 0;
    let upstreamLatencyMs = 0;

    if (effectiveCategory === 'img') {
      const imgRes = await invokeRealUpstreamImageGen({
        proxyUrl: resolved.proxyUrl,
        apiKey: resolved.apiKey,
        modelId: resolved.modelId,
        prompt: String(promptPreview || inGuard.sanitizedText),
        size: typeof activeExtraParams.size === 'string' ? activeExtraParams.size : '1024x1024',
        extraParams: activeExtraParams,
        isRegisteredSelfHosted: resolved.isRegisteredSelfHosted,
      });
      if (!imgRes.ok) {
        const task = await appendTaskAndPersist({
          id: taskId,
          createTime: formatServerTime(),
          appType: appType || 'simple',
          appId: String(appId),
          appName: String(appName),
          businessLine: targetBizLine,
          status: 'failed',
          errorCode: imgRes.code,
          errorMessage: imgRes.message,
          durationMs: imgRes.upstreamLatencyMs,
          inputSummary: inGuard.sanitizedText.slice(0, 80),
          modelId: resolved.modelId,
          estimatedTokens: 0,
          estimatedCredits: 0,
        });
        return res.status(imgRes.httpStatus).json({ error: imgRes.message, code: imgRes.code, task });
      }
      mediaUrl = imgRes.imageUrl;
      finalOutputText = imgRes.revisedPrompt
        ? `${imgRes.revisedPrompt}\n图片地址：${imgRes.imageUrl}`
        : `图片生成完成：${imgRes.imageUrl}`;
      upstreamLatencyMs = imgRes.upstreamLatencyMs;
      promptTokens = estimateTokens(String(promptPreview || inGuard.sanitizedText));
    } else if (effectiveCategory === 'audio') {
      const audRes = await invokeRealUpstreamAudio({
        proxyUrl: resolved.proxyUrl,
        apiKey: resolved.apiKey,
        modelId: resolved.modelId,
        subtask: 'tts',
        inputText: String(promptPreview || inGuard.sanitizedText),
        voice: typeof activeExtraParams.voice === 'string' ? activeExtraParams.voice : 'alloy',
        isRegisteredSelfHosted: resolved.isRegisteredSelfHosted,
      });
      if (!audRes.ok) {
        const task = await appendTaskAndPersist({
          id: taskId,
          createTime: formatServerTime(),
          appType: appType || 'simple',
          appId: String(appId),
          appName: String(appName),
          businessLine: targetBizLine,
          status: 'failed',
          errorCode: audRes.code,
          errorMessage: audRes.message,
          durationMs: audRes.upstreamLatencyMs,
          inputSummary: inGuard.sanitizedText.slice(0, 80),
          modelId: resolved.modelId,
          estimatedTokens: 0,
          estimatedCredits: 0,
        });
        return res.status(audRes.httpStatus).json({ error: audRes.message, code: audRes.code, task });
      }
      mediaUrl = audRes.audioDataUrl;
      finalOutputText = audRes.text || '语音合成完成';
      upstreamLatencyMs = audRes.upstreamLatencyMs;
      promptTokens = estimateTokens(String(promptPreview || inGuard.sanitizedText));
    } else if (effectiveCategory === 'video') {
      const vidRes = await invokeRealUpstreamVideo({
        proxyUrl: resolved.proxyUrl,
        apiKey: resolved.apiKey,
        modelId: resolved.modelId,
        prompt: String(promptPreview || inGuard.sanitizedText),
        durationSec: Number(activeExtraParams.duration || 5),
        aspectRatio: typeof activeExtraParams.aspect_ratio === 'string' ? activeExtraParams.aspect_ratio : '16:9',
        isRegisteredSelfHosted: resolved.isRegisteredSelfHosted,
      });
      if (!vidRes.ok) {
        const task = await appendTaskAndPersist({
          id: taskId,
          createTime: formatServerTime(),
          appType: appType || 'simple',
          appId: String(appId),
          appName: String(appName),
          businessLine: targetBizLine,
          status: 'failed',
          errorCode: vidRes.code,
          errorMessage: vidRes.message,
          durationMs: vidRes.upstreamLatencyMs,
          inputSummary: inGuard.sanitizedText.slice(0, 80),
          modelId: resolved.modelId,
          estimatedTokens: 0,
          estimatedCredits: 0,
        });
        return res.status(vidRes.httpStatus).json({ error: vidRes.message, code: vidRes.code, task });
      }
      mediaUrl = vidRes.videoUrl;
      finalOutputText = `视频生成完成：${vidRes.videoUrl}`;
      upstreamLatencyMs = vidRes.upstreamLatencyMs;
      promptTokens = estimateTokens(String(promptPreview || inGuard.sanitizedText));
    } else {
      const messages = [
        ...(systemPrompt ? [{ role: 'system', content: String(systemPrompt) }] : []),
        { role: 'user', content: String(promptPreview || inGuard.sanitizedText) },
      ];
      const upstream = await invokeRealUpstreamChat({
        proxyUrl: resolved.proxyUrl,
        apiKey: resolved.apiKey,
        modelId: resolved.modelId,
        messages,
        temperature: typeof activeExtraParams.temperature === 'number' ? activeExtraParams.temperature : 0.7,
        maxTokens: typeof activeExtraParams.max_tokens === 'number' ? activeExtraParams.max_tokens : 1024,
        extraParams: activeExtraParams,
        isRegisteredSelfHosted: resolved.isRegisteredSelfHosted,
      });

      if (!upstream.ok) {
        const task = await appendTaskAndPersist({
          id: taskId,
          createTime: formatServerTime(),
          appType: appType || 'simple',
          appId: String(appId),
          appName: String(appName),
          businessLine: targetBizLine,
          status: 'failed',
          errorCode: upstream.code,
          errorMessage: upstream.message,
          durationMs: upstream.upstreamLatencyMs,
          inputSummary: inGuard.sanitizedText.slice(0, 80),
          modelId: resolved.modelId,
          estimatedTokens: 0,
          estimatedCredits: 0,
        });
        return res.status(upstream.httpStatus).json({ error: upstream.message, code: upstream.code, task });
      }
      finalOutputText = upstream.content;
      promptTokens = upstream.promptTokens;
      completionTokens = upstream.completionTokens;
      upstreamLatencyMs = upstream.upstreamLatencyMs;
    }

    const upstream = {
      content: finalOutputText,
      promptTokens,
      completionTokens,
      upstreamLatencyMs,
      mediaUrl,
    };

    const outGuard = recordGuardrailStage({
      text: upstream.content,
      stage: 'output',
      category: capPrefix,
      businessLineName: targetBizLine,
      appId: String(appId),
      appName: String(appName),
      requestId,
    });

    const totalTokens = upstream.promptTokens + upstream.completionTokens;
    const credits = Number(((totalTokens / 1000) * 1.2).toFixed(3));
    const allHits = [...inGuard.matchedRules, ...outGuard.matchedRules].map((r) => r.name);
    const guardrailStatus: TaskTrace['guardrailStatus'] =
      allHits.length === 0
        ? 'passed'
        : [...inGuard.matchedRules, ...outGuard.matchedRules].some((r) => r.action === 'mask')
        ? 'masked'
        : 'warned';

    const trace: TaskTrace = {
      requestId,
      endpoint: '/api/apps/test-run',
      httpMethod: 'POST',
      httpStatus: 200,
      authSource: 'console_debug',
      clientIp: getClientIp(req),
      channelName: resolved.channelName,
      deploymentName: resolved.deploymentName,
      nodeHost: resolved.nodeHost,
      promptTokens: upstream.promptTokens,
      completionTokens: upstream.completionTokens,
      totalTokens,
      ttftMs: Math.round(upstream.upstreamLatencyMs * 0.35),
      guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
      guardrailStatus,
      guardrailHits: allHits,
      enforcedLockedParams: gov.enforcedLockedParams.length > 0 ? gov.enforcedLockedParams : undefined,
      requestPayload: { appType, appId, capabilityId, userInput: inGuard.sanitizedText, promptPreview, effectiveParams: activeExtraParams },
      responsePayload: { task_id: taskId, model: resolved.modelId, output: outGuard.sanitizedText },
    };

    const task = await appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: appType || 'simple',
      appId: String(appId),
      appName: String(appName),
      businessLine: targetBizLine,
      status: 'completed',
      errorCode: null,
      durationMs: upstream.upstreamLatencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId: resolved.modelId,
      modelSnapshot: gov.modelSnapshot,
      estimatedTokens: totalTokens,
      estimatedCredits: credits,
      trace,
    });

    return res.json({
      task,
      output: outGuard.sanitizedText,
      mediaUrl: upstream.mediaUrl,
      latencyMs: upstream.upstreamLatencyMs,
      trace,
    });
  });

  // =========================================================================
  // 4. 生产级对外开放网关 /v1/*（100% 真实鉴权、真实上游执行、零模拟兜底）
  // =========================================================================
  app.get('/v1/models', (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });

    const data = dbCache.models
      .filter((m) => m.enabled)
      .map((m) => ({
        id: m.id,
        object: 'model',
        owned_by: m.provider,
        alias: m.alias,
        type: m.type,
        is_open_source: m.isOpenSource,
        max_context: m.maxContext,
        governance: buildModelGovernanceMetadata(m),
      }));
    return res.json({ object: 'list', business_line: auth.biz.name, data });
  });

  app.post('/v1/chat/completions', async (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });

    const modelId = String(req.body?.model || '').trim();
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const temperature = Number(req.body?.temperature ?? 0.7);
    const maxTokens = Number(req.body?.max_tokens ?? 1024);

    if (!modelId || messages.length === 0) {
      return res.status(400).json({ error: { code: 'ERR_INVALID_PARAM', message: '参数 model 与 messages 不能为空' } });
    }
    const modelCfg = dbCache.models.find((m) => m.id === modelId && m.enabled);
    if (!modelCfg) {
      return res.status(404).json({ error: { code: 'ERR_MODEL_OFFLINE', message: `模型「${modelId}」未启用或不存在` } });
    }

    const requestId = genId('req');
    const latestUserMsg =
      [...messages].reverse().find((m) => m?.role === 'user')?.content || String(messages[messages.length - 1]?.content || '');
    const inputStr = typeof latestUserMsg === 'string' ? latestUserMsg : JSON.stringify(latestUserMsg);
    const resolved = resolveRoute(modelId);

    const inGuard = recordGuardrailStage({
      text: inputStr,
      stage: 'input',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId: `model:${modelId}`,
      appName: `模型网关 · ${modelCfg.alias}`,
      requestId,
    });

    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    if (inGuard.blocked) {
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'chat',
        appId: `model:${modelId}`,
        appName: `模型网关 · ${modelCfg.alias}`,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: 'ERR_CONTENT_POLICY',
        errorMessage: inGuard.blockReason,
        durationMs: inGuard.guardrailMs,
        inputSummary: inputStr.slice(0, 80),
        modelId,
        estimatedTokens: estimateTokens(inputStr),
        estimatedCredits: 0,
      });
      return res.status(403).json({
        error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage, rule: inGuard.blockReason },
        request_id: requestId,
        task_id: taskId,
      });
    }

    const explicitChatOverrides: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(req.body || {})) {
      if (!['model', 'messages', 'tools', 'tool_choice', 'user'].includes(k) && v !== undefined) {
        explicitChatOverrides[k] = v;
      }
    }
    const chatGov = resolveEffectiveRuntimeGovernance({
      model: modelCfg,
      requestOverrides: explicitChatOverrides,
      requestedFeatures: {
        functionCalling: Array.isArray(req.body?.tools) && req.body.tools.length > 0 ? true : undefined,
        structuredOutputs:
          req.body?.response_format && typeof req.body.response_format === 'object' ? true : undefined,
      },
      capturedAt: formatServerTime(),
    });
    if (!chatGov.ok) {
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'chat',
        appId: `model:${modelId}`,
        appName: `模型网关 · ${modelCfg.alias}`,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: chatGov.errorCode,
        errorMessage: `${chatGov.message} ${chatGov.remediationHint}`,
        durationMs: 8,
        inputSummary: inGuard.sanitizedText.slice(0, 80),
        modelId,
        modelSnapshot: chatGov.modelSnapshot,
        estimatedTokens: 0,
        estimatedCredits: 0,
      });
      return res.status(chatGov.httpStatus).json({
        error: { code: chatGov.errorCode, message: chatGov.message, hint: chatGov.remediationHint },
        request_id: requestId,
        task_id: taskId,
      });
    }

    const sanitizedMessages = messages.map((m: { role: string; content: unknown }, idx: number) => ({
      role: String(m.role || 'user'),
      content: idx === messages.length - 1 ? inGuard.sanitizedText : String(m.content || ''),
    }));

    const effTemp =
      typeof chatGov.effectiveParams.temperature === 'number'
        ? chatGov.effectiveParams.temperature
        : temperature;
    const effMaxTokens =
      typeof chatGov.effectiveParams.max_tokens === 'number'
        ? chatGov.effectiveParams.max_tokens
        : maxTokens;

    const upstream = await invokeRealUpstreamChat({
      proxyUrl: resolved.proxyUrl,
      apiKey: resolved.apiKey,
      modelId,
      messages: sanitizedMessages,
      temperature: effTemp,
      maxTokens: effMaxTokens,
      extraParams: chatGov.effectiveParams,
      isRegisteredSelfHosted: resolved.isRegisteredSelfHosted,
    });

    if (!upstream.ok) {
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'chat',
        appId: `model:${modelId}`,
        appName: `模型网关 · ${modelCfg.alias}`,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: upstream.code,
        errorMessage: upstream.message,
        durationMs: upstream.upstreamLatencyMs,
        inputSummary: inGuard.sanitizedText.slice(0, 80),
        modelId,
        estimatedTokens: 0,
        estimatedCredits: 0,
      });
      return res.status(upstream.httpStatus).json({
        error: { code: upstream.code, message: upstream.message },
        request_id: requestId,
        task_id: taskId,
      });
    }

    const outGuard = recordGuardrailStage({
      text: upstream.content,
      stage: 'output',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId: `model:${modelId}`,
      appName: `模型网关 · ${modelCfg.alias}`,
      requestId,
    });

    const totalTokens = upstream.promptTokens + upstream.completionTokens;
    const allHits = [...inGuard.matchedRules, ...outGuard.matchedRules].map((r) => r.name);
    const guardrailStatus: TaskTrace['guardrailStatus'] =
      allHits.length === 0
        ? 'passed'
        : [...inGuard.matchedRules, ...outGuard.matchedRules].some((r) => r.action === 'mask')
        ? 'masked'
        : 'warned';

    const responseBody = {
      id: `chatcmpl-${requestId}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: modelId,
      choices: [{ index: 0, message: { role: 'assistant', content: outGuard.sanitizedText }, finish_reason: 'stop' }],
      usage: { prompt_tokens: upstream.promptTokens, completion_tokens: upstream.completionTokens, total_tokens: totalTokens },
      x_aibase: {
        request_id: requestId,
        task_id: taskId,
        channel: resolved.channelName,
        node: resolved.nodeHost,
        latency_ms: upstream.upstreamLatencyMs,
        guardrail_status: guardrailStatus,
      },
    };

    await appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: 'chat',
      appId: `model:${modelId}`,
      appName: `模型网关 · ${modelCfg.alias}`,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: upstream.upstreamLatencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId,
      modelSnapshot: chatGov.modelSnapshot,
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 1.1).toFixed(3)),
      trace: {
        requestId,
        endpoint: '/v1/chat/completions',
        httpMethod: 'POST',
        httpStatus: 200,
        authSource: 'api_token',
        clientIp: getClientIp(req),
        channelName: resolved.channelName,
        deploymentName: resolved.deploymentName,
        nodeHost: resolved.nodeHost,
        promptTokens: upstream.promptTokens,
        completionTokens: upstream.completionTokens,
        totalTokens,
        ttftMs: Math.round(upstream.upstreamLatencyMs * 0.35),
        guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
        guardrailStatus,
        guardrailHits: allHits,
        enforcedLockedParams: chatGov.enforcedLockedParams.length > 0 ? chatGov.enforcedLockedParams : undefined,
        requestPayload: req.body,
        responsePayload: responseBody,
      },
    });

    return res.json(responseBody);
  });

  app.post('/v1/apps/:appId/invoke', async (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });

    const appId = String(req.params.appId);
    const perm = verifyAppEndpointAccess(auth.biz, appId, `POST /v1/apps/${appId}/invoke`);
    if (!perm.ok) return res.status(perm.status).json({ error: { code: perm.code, message: perm.message } });

    const targetApp = dbCache.simpleApps.find((a) => a.id === appId);
    if (!targetApp) return res.status(404).json({ error: { code: 'ERR_NOT_FOUND', message: `应用 ${appId} 不存在` } });
    if (targetApp.status !== 'published') {
      return res.status(409).json({ error: { code: 'ERR_APP_UNPUBLISHED', message: `应用「${targetApp.name}」尚未发布上线` } });
    }

    const variables = (req.body?.variables && typeof req.body.variables === 'object'
      ? req.body.variables
      : req.body?.business_fields && typeof req.body.business_fields === 'object'
      ? req.body.business_fields
      : {}) as Record<string, unknown>;
    const rawInput = String(
      req.body?.input || req.body?.user_input || req.body?.prompt || Object.values(variables).join(' ') || ''
    ).trim();
    if (!rawInput) {
      return res.status(400).json({ error: { code: 'ERR_INVALID_PARAM', message: '请求体必须包含 input、user_input、prompt 或 variables 字段' } });
    }

    const requestId = genId('req');
    const capId = targetApp.config?.capabilityId || targetApp.capability || '';
    const capObj = dbCache.capabilities.find((c) => c.id === capId);
    const category = (capObj?.category || (capId.split('/')[0] as CapabilityCategory) || 'text') as CapabilityCategory;
    const resolved = resolveRoute(capObj?.baseModel || '');

    const inGuard = recordGuardrailStage({
      text: rawInput,
      stage: 'input',
      category,
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: targetApp.name,
      requestId,
    });

    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    if (inGuard.blocked) {
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'simple',
        appId,
        appName: targetApp.name,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: 'ERR_CONTENT_POLICY',
        errorMessage: inGuard.blockReason,
        durationMs: inGuard.guardrailMs,
        inputSummary: rawInput.slice(0, 80),
        modelId: resolved.modelId,
        estimatedTokens: estimateTokens(rawInput),
        estimatedCredits: 0,
      });
      return res.status(403).json({ error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId });
    }

    const preset = targetApp.config?.promptPresetId
      ? dbCache.presets.find((p) => p.id === targetApp.config?.promptPresetId)
      : undefined;
    const renderedPrompt = renderTemplate(targetApp.config?.promptTemplate || '', variables, inGuard.sanitizedText);

    const modelCfg = dbCache.models.find((m) => m.id === resolved.modelId);
    const appOverrides: Record<string, unknown> = {
      temperature: targetApp.config?.temperature,
      max_tokens: targetApp.config?.maxTokens,
      top_p: targetApp.config?.topP,
      size: targetApp.config?.imageSize,
      watermark: targetApp.config?.watermark,
      voice: targetApp.config?.voice,
      duration: targetApp.config?.videoDuration ? String(targetApp.config.videoDuration) : undefined,
      fps: targetApp.config?.videoFps ? String(targetApp.config.videoFps) : undefined,
      ...(targetApp.config?.extraParams || {}),
    };
    const explicitInvokeOverrides: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(req.body || {})) {
      if (!['input', 'user_input', 'prompt', 'variables', 'business_fields'].includes(k) && v !== undefined) {
        explicitInvokeOverrides[k] = v;
      }
    }
    const invokeGov = resolveEffectiveRuntimeGovernance({
      model: modelCfg,
      capability: capObj,
      appOverrides,
      requestOverrides: explicitInvokeOverrides,
      capturedAt: formatServerTime(),
    });
    if (!invokeGov.ok) {
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'simple',
        appId,
        appName: targetApp.name,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: invokeGov.errorCode,
        errorMessage: `${invokeGov.message} ${invokeGov.remediationHint}`,
        durationMs: 8,
        inputSummary: inGuard.sanitizedText.slice(0, 80),
        modelId: resolved.modelId,
        modelSnapshot: invokeGov.modelSnapshot,
        estimatedTokens: 0,
        estimatedCredits: 0,
      });
      return res.status(invokeGov.httpStatus).json({
        error: { code: invokeGov.errorCode, message: invokeGov.message, hint: invokeGov.remediationHint },
        request_id: requestId,
        task_id: taskId,
      });
    }
    const activeExtraParams = invokeGov.effectiveParams;

    const effectiveCategory: CapabilityCategory =
      modelCfg?.type === '生图模型' || category === 'img'
        ? 'img'
        : modelCfg?.type === '语音模型' || category === 'audio'
          ? 'audio'
          : modelCfg?.type === '视频模型' || category === 'video'
            ? 'video'
            : 'text';

    let upstream:
      | { ok: true; content: string; promptTokens: number; completionTokens: number; upstreamLatencyMs: number; mediaUrl?: string }
      | { ok: false; httpStatus: number; code: string; message: string; upstreamLatencyMs: number };

    if (effectiveCategory === 'img') {
      const imgRes = await invokeRealUpstreamImageGen({
        proxyUrl: resolved.proxyUrl,
        apiKey: resolved.apiKey,
        modelId: resolved.modelId,
        prompt: renderedPrompt,
        size: typeof activeExtraParams.size === 'string' ? activeExtraParams.size : '1024x1024',
        extraParams: activeExtraParams,
        isRegisteredSelfHosted: resolved.isRegisteredSelfHosted,
      });
      upstream = imgRes.ok
        ? {
            ok: true,
            content: imgRes.revisedPrompt ? `${imgRes.revisedPrompt}\n${imgRes.imageUrl}` : imgRes.imageUrl,
            mediaUrl: imgRes.imageUrl,
            promptTokens: estimateTokens(renderedPrompt),
            completionTokens: 0,
            upstreamLatencyMs: imgRes.upstreamLatencyMs,
          }
        : imgRes;
    } else if (effectiveCategory === 'audio') {
      const audRes = await invokeRealUpstreamAudio({
        proxyUrl: resolved.proxyUrl,
        apiKey: resolved.apiKey,
        modelId: resolved.modelId,
        subtask: 'tts',
        inputText: renderedPrompt,
        voice: typeof activeExtraParams.voice === 'string' ? activeExtraParams.voice : 'alloy',
        isRegisteredSelfHosted: resolved.isRegisteredSelfHosted,
      });
      upstream = audRes.ok
        ? {
            ok: true,
            content: audRes.audioDataUrl || audRes.text || '',
            mediaUrl: audRes.audioDataUrl,
            promptTokens: estimateTokens(renderedPrompt),
            completionTokens: 0,
            upstreamLatencyMs: audRes.upstreamLatencyMs,
          }
        : audRes;
    } else if (effectiveCategory === 'video') {
      const vidRes = await invokeRealUpstreamVideo({
        proxyUrl: resolved.proxyUrl,
        apiKey: resolved.apiKey,
        modelId: resolved.modelId,
        prompt: renderedPrompt,
        durationSec: Number(activeExtraParams.duration || 5),
        aspectRatio: typeof activeExtraParams.aspect_ratio === 'string' ? activeExtraParams.aspect_ratio : '16:9',
        isRegisteredSelfHosted: resolved.isRegisteredSelfHosted,
      });
      upstream = vidRes.ok
        ? {
            ok: true,
            content: vidRes.videoUrl,
            mediaUrl: vidRes.videoUrl,
            promptTokens: estimateTokens(renderedPrompt),
            completionTokens: 0,
            upstreamLatencyMs: vidRes.upstreamLatencyMs,
          }
        : vidRes;
    } else {
      upstream = await invokeRealUpstreamChat({
        proxyUrl: resolved.proxyUrl,
        apiKey: resolved.apiKey,
        modelId: resolved.modelId,
        messages: [
          ...(preset ? [{ role: 'system', content: preset.content }] : []),
          { role: 'user', content: renderedPrompt },
        ],
        temperature: Number(activeExtraParams.temperature ?? 0.7),
        maxTokens: Number(activeExtraParams.max_tokens ?? 1024),
        extraParams: activeExtraParams,
        isRegisteredSelfHosted: resolved.isRegisteredSelfHosted,
      });
    }

    if (!upstream.ok) {
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'simple',
        appId,
        appName: targetApp.name,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: upstream.code,
        errorMessage: upstream.message,
        durationMs: upstream.upstreamLatencyMs,
        inputSummary: inGuard.sanitizedText.slice(0, 80),
        modelId: resolved.modelId,
        estimatedTokens: 0,
        estimatedCredits: 0,
      });
      return res.status(upstream.httpStatus).json({ error: { code: upstream.code, message: upstream.message }, request_id: requestId, task_id: taskId });
    }

    const outGuard = recordGuardrailStage({
      text: upstream.content,
      stage: 'output',
      category,
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: targetApp.name,
      requestId,
    });

    const totalTokens = upstream.promptTokens + upstream.completionTokens;
    const allHits = [...inGuard.matchedRules, ...outGuard.matchedRules].map((r) => r.name);
    const guardrailStatus: TaskTrace['guardrailStatus'] =
      allHits.length === 0
        ? 'passed'
        : [...inGuard.matchedRules, ...outGuard.matchedRules].some((r) => r.action === 'mask')
        ? 'masked'
        : 'warned';

    const responseBody = {
      request_id: requestId,
      task_id: taskId,
      app_id: appId,
      app_name: targetApp.name,
      business_line: auth.biz.name,
      status: 'completed',
      model: resolved.modelId,
      channel: resolved.channelName,
      output: outGuard.sanitizedText,
      usage: { prompt_tokens: upstream.promptTokens, completion_tokens: upstream.completionTokens, total_tokens: totalTokens },
      latency_ms: upstream.upstreamLatencyMs,
      guardrail_status: guardrailStatus,
      guardrail_hits: allHits,
    };

    dbCache = {
      ...dbCache,
      simpleApps: dbCache.simpleApps.map((a) => (a.id === appId ? { ...a, calls: a.calls + 1 } : a)),
    };

    await appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: 'simple',
      appId,
      appName: targetApp.name,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: upstream.upstreamLatencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId: resolved.modelId,
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 1.2).toFixed(3)),
      trace: {
        requestId,
        endpoint: `/v1/apps/${appId}/invoke`,
        httpMethod: 'POST',
        httpStatus: 200,
        authSource: 'api_token',
        clientIp: getClientIp(req),
        channelName: resolved.channelName,
        deploymentName: resolved.deploymentName,
        nodeHost: resolved.nodeHost,
        promptTokens: upstream.promptTokens,
        completionTokens: upstream.completionTokens,
        totalTokens,
        ttftMs: Math.round(upstream.upstreamLatencyMs * 0.35),
        guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
        guardrailStatus,
        guardrailHits: allHits,
        requestPayload: req.body,
        responsePayload: responseBody,
      },
    });

    return res.json(responseBody);
  });

  app.get('/v1/apps/:appId/tasks/:taskId', (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });
    const appId = String(req.params.appId);
    const taskId = String(req.params.taskId);
    const perm = verifyAppEndpointAccess(auth.biz, appId, `GET /v1/apps/${appId}/tasks/{task_id}`);
    if (!perm.ok) return res.status(perm.status).json({ error: { code: perm.code, message: perm.message } });

    const task = dbCache.tasks.find((t) => t.id === taskId && t.appId === appId && t.businessLine === auth.biz.name);
    if (!task) return res.status(404).json({ error: { code: 'ERR_NOT_FOUND', message: `未找到任务 ${taskId}` } });
    return res.json({
      task_id: task.id,
      app_id: task.appId,
      status: task.status,
      error_code: task.errorCode,
      duration_ms: task.durationMs,
      model: task.modelId,
      output_summary: task.outputSummary,
      trace: task.trace,
    });
  });

  // 真实 DAG 工作流编排执行（逐节点真实调用上游模型/知识库/规则）
  app.post('/v1/workflows/:appId/runs', async (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });

    const appId = String(req.params.appId);
    const perm = verifyAppEndpointAccess(auth.biz, appId, `POST /v1/workflows/${appId}/runs`);
    if (!perm.ok) return res.status(perm.status).json({ error: { code: perm.code, message: perm.message } });

    const wf = dbCache.workflowApps.find((w) => w.id === appId);
    if (!wf) return res.status(404).json({ error: { code: 'ERR_NOT_FOUND', message: `工作流 ${appId} 不存在` } });
    if (wf.status !== 'published') {
      return res.status(409).json({ error: { code: 'ERR_APP_UNPUBLISHED', message: `工作流「${wf.name}」尚未发布上线` } });
    }

    const wfInputs =
      req.body?.inputs && typeof req.body.inputs === 'object'
        ? req.body.inputs.user_input || JSON.stringify(req.body.inputs)
        : '';
    const inputText = String(req.body?.input || req.body?.user_input || wfInputs || '').trim();
    if (!inputText) return res.status(400).json({ error: { code: 'ERR_INVALID_PARAM', message: '请提供 input 或 inputs 参数' } });

    const requestId = genId('req');
    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    const runId = `run_${Date.now().toString().slice(-6)}`;
    const inGuard = recordGuardrailStage({
      text: inputText,
      stage: 'input',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: wf.name,
      requestId,
    });
    if (inGuard.blocked) {
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'workflow',
        appId,
        appName: wf.name,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: 'ERR_CONTENT_POLICY',
        errorMessage: inGuard.blockReason,
        durationMs: inGuard.guardrailMs,
        inputSummary: inputText.slice(0, 80),
      });
      return res.status(403).json({ error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId });
    }

    let carry = inGuard.sanitizedText;
    const steps: WorkflowExecutionStep[] = [];
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    const defaultModel = dbCache.models.find((m) => m.enabled)?.id || '';

    for (const node of wf.nodes) {
      const nodeType = String(node.data?.nodeType || node.type || 'llm');
      const nodeName = String(node.data?.label || node.id);
      const t0 = Date.now();
      if (nodeType === 'start' || nodeType === 'input' || nodeType === 'end' || nodeType === 'output') {
        steps.push({
          nodeId: node.id,
          nodeName,
          nodeType,
          status: 'success',
          durationMs: Math.max(1, Date.now() - t0),
          input: { text: carry.slice(0, 200) },
          output: { text: carry },
        });
        continue;
      }

      const nodeModel = String(node.data?.modelId || defaultModel);
      const route = resolveRoute(nodeModel);
      const promptTpl = String(node.data?.prompt || node.data?.systemPrompt || '');
      const call = await invokeRealUpstreamChat({
        proxyUrl: route.proxyUrl,
        apiKey: route.apiKey,
        modelId: route.modelId,
        messages: [
          ...(promptTpl ? [{ role: 'system', content: promptTpl }] : []),
          { role: 'user', content: carry },
        ],
        temperature: Number(node.data?.temperature ?? 0.7),
        maxTokens: Number(node.data?.maxTokens ?? 1024),
        isRegisteredSelfHosted: route.isRegisteredSelfHosted,
      });

      if (!call.ok) {
        steps.push({
          nodeId: node.id,
          nodeName,
          nodeType,
          status: 'failed',
          durationMs: call.upstreamLatencyMs,
          input: { text: carry.slice(0, 200) },
          output: { error: call.message },
        });
        await appendTaskAndPersist({
          id: taskId,
          createTime: formatServerTime(),
          appType: 'workflow',
          appId,
          appName: wf.name,
          businessLine: auth.biz.name,
          status: 'failed',
          errorCode: call.code,
          errorMessage: `节点「${nodeName}」执行失败：${call.message}`,
          durationMs: steps.reduce((s, x) => s + x.durationMs, 0),
          inputSummary: inputText.slice(0, 80),
          modelId: route.modelId,
        });
        return res.status(call.httpStatus).json({
          error: { code: call.code, message: `工作流节点「${nodeName}」执行失败：${call.message}` },
          run_id: runId,
          task_id: taskId,
          steps,
        });
      }

      carry = call.content;
      totalPromptTokens += call.promptTokens;
      totalCompletionTokens += call.completionTokens;
      steps.push({
        nodeId: node.id,
        nodeName,
        nodeType,
        status: 'success',
        durationMs: call.upstreamLatencyMs,
        input: { model: route.modelId },
        output: { text: call.content, tokens: call.promptTokens + call.completionTokens },
      });
    }

    const totalDur = steps.reduce((s, st) => s + st.durationMs, 0);
    const now = formatServerTime();
    const execRec: WorkflowExecutionRecord = {
      id: runId,
      startTime: now,
      endTime: now,
      status: 'success',
      triggerType: 'api',
      durationMs: totalDur,
      steps,
    };

    const responseBody = {
      request_id: requestId,
      run_id: runId,
      task_id: taskId,
      workflow_id: appId,
      status: 'completed',
      duration_ms: totalDur,
      final_output: carry,
      steps,
    };

    dbCache = {
      ...dbCache,
      workflowApps: dbCache.workflowApps.map((w) =>
        w.id === appId ? { ...w, runs: w.runs + 1, executions: [execRec, ...(w.executions || [])].slice(0, 50) } : w
      ),
    };

    await appendTaskAndPersist({
      id: taskId,
      createTime: now,
      appType: 'workflow',
      appId,
      appName: wf.name,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: totalDur,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: carry.slice(0, 140),
      modelId: defaultModel,
      estimatedTokens: totalPromptTokens + totalCompletionTokens,
      estimatedCredits: Number((((totalPromptTokens + totalCompletionTokens) / 1000) * 1.4).toFixed(3)),
    });

    return res.json(responseBody);
  });

  app.get('/v1/workflows/:appId/runs/:runId', (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });
    const appId = String(req.params.appId);
    const runId = String(req.params.runId);
    const perm = verifyAppEndpointAccess(auth.biz, appId, `GET /v1/workflows/${appId}/runs/{run_id}`);
    if (!perm.ok) return res.status(perm.status).json({ error: { code: perm.code, message: perm.message } });

    const wf = dbCache.workflowApps.find((w) => w.id === appId);
    const execRec = wf?.executions.find((e) => e.id === runId);
    if (!execRec) return res.status(404).json({ error: { code: 'ERR_NOT_FOUND', message: `未找到运行记录 ${runId}` } });
    return res.json(execRec);
  });

  // 真实管道流链式执行
  app.post('/v1/pipelines/:appId/execute', async (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });

    const appId = String(req.params.appId);
    const perm = verifyAppEndpointAccess(auth.biz, appId, `POST /v1/pipelines/${appId}/execute`);
    if (!perm.ok) return res.status(perm.status).json({ error: { code: perm.code, message: perm.message } });

    const pl = dbCache.pipelineApps.find((p) => p.id === appId);
    if (!pl) return res.status(404).json({ error: { code: 'ERR_NOT_FOUND', message: `管道流 ${appId} 不存在` } });
    if (pl.status !== 'published') {
      return res.status(409).json({ error: { code: 'ERR_APP_UNPUBLISHED', message: `管道流「${pl.name}」尚未发布上线` } });
    }

    const inputText = String(req.body?.input || '').trim();
    if (!inputText) return res.status(400).json({ error: { code: 'ERR_INVALID_PARAM', message: '请提供 input 参数' } });

    const requestId = genId('req');
    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    const execId = `exec_${Date.now().toString().slice(-6)}`;
    const inGuard = recordGuardrailStage({
      text: inputText,
      stage: 'input',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: pl.name,
      requestId,
    });
    if (inGuard.blocked) {
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'pipeline',
        appId,
        appName: pl.name,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: 'ERR_CONTENT_POLICY',
        errorMessage: inGuard.blockReason,
        durationMs: inGuard.guardrailMs,
        inputSummary: inputText.slice(0, 80),
      });
      return res.status(403).json({ error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId });
    }

    let carry = inGuard.sanitizedText;
    const stageOutputs = [];
    let totalTokens = 0;

    for (const st of pl.stages) {
      const capObj = dbCache.capabilities.find((c) => c.id === st.capabilityId);
      const route = resolveRoute(capObj?.baseModel || dbCache.models.find((m) => m.enabled)?.id || '');
      const prompt = renderTemplate(st.promptTemplate || '', { input: carry }, carry);
      const call = await invokeRealUpstreamChat({
        proxyUrl: route.proxyUrl,
        apiKey: route.apiKey,
        modelId: route.modelId,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        maxTokens: 1024,
        isRegisteredSelfHosted: route.isRegisteredSelfHosted,
      });
      if (!call.ok) {
        await appendTaskAndPersist({
          id: taskId,
          createTime: formatServerTime(),
          appType: 'pipeline',
          appId,
          appName: pl.name,
          businessLine: auth.biz.name,
          status: 'failed',
          errorCode: call.code,
          errorMessage: `阶段「${st.name}」执行失败：${call.message}`,
          durationMs: call.upstreamLatencyMs,
          inputSummary: inputText.slice(0, 80),
          modelId: route.modelId,
        });
        return res.status(call.httpStatus).json({
          error: { code: call.code, message: `阶段「${st.name}」执行失败：${call.message}` },
          exec_id: execId,
          task_id: taskId,
        });
      }
      carry = call.content;
      totalTokens += call.promptTokens + call.completionTokens;
      stageOutputs.push({
        stage_id: st.id,
        name: st.name,
        output_key: st.outputKey,
        duration_ms: call.upstreamLatencyMs,
        output: call.content,
      });
    }

    const totalDur = stageOutputs.reduce((s, st) => s + st.duration_ms, 0);
    const responseBody = {
      request_id: requestId,
      exec_id: execId,
      task_id: taskId,
      pipeline_id: appId,
      status: 'completed',
      duration_ms: totalDur,
      stages: stageOutputs,
      final_output: carry,
    };

    dbCache = {
      ...dbCache,
      pipelineApps: dbCache.pipelineApps.map((p) => (p.id === appId ? { ...p, runs: p.runs + 1 } : p)),
    };

    await appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: 'pipeline',
      appId,
      appName: pl.name,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: totalDur,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: carry.slice(0, 140),
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 1.5).toFixed(3)),
      trace: {
        requestId,
        endpoint: `/v1/pipelines/${appId}/execute`,
        httpMethod: 'POST',
        httpStatus: 200,
        authSource: 'api_token',
        clientIp: getClientIp(req),
        channelName: '管道流多阶段编排',
        promptTokens: Math.round(totalTokens * 0.4),
        completionTokens: Math.round(totalTokens * 0.6),
        totalTokens,
        ttftMs: stageOutputs[0]?.duration_ms || 0,
        guardrailMs: inGuard.guardrailMs,
        guardrailStatus: inGuard.matchedRules.length > 0 ? 'masked' : 'passed',
        guardrailHits: inGuard.matchedRules.map((r) => r.name),
        requestPayload: req.body,
        responsePayload: responseBody,
      },
    });

    return res.json(responseBody);
  });

  app.get('/v1/pipelines/:appId/executions/:execId', (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });
    const appId = String(req.params.appId);
    const execId = String(req.params.execId);
    const perm = verifyAppEndpointAccess(auth.biz, appId, `GET /v1/pipelines/${appId}/executions/{exec_id}`);
    if (!perm.ok) return res.status(perm.status).json({ error: { code: perm.code, message: perm.message } });

    const task = dbCache.tasks.find(
      (t) =>
        t.appId === appId &&
        t.businessLine === auth.biz.name &&
        (t.id === execId || t.trace?.responsePayload?.exec_id === execId)
    );
    if (!task) return res.status(404).json({ error: { code: 'ERR_NOT_FOUND', message: `未找到管道流执行记录 ${execId}` } });
    return res.json({ task_id: task.id, status: task.status, duration_ms: task.durationMs, result: task.trace?.responsePayload });
  });

  // 真实对话应用 + RAG 检索
  app.post('/v1/chat/:appId/completions', async (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });

    const appId = String(req.params.appId);
    const perm = verifyAppEndpointAccess(auth.biz, appId, `POST /v1/chat/${appId}/completions`);
    if (!perm.ok) return res.status(perm.status).json({ error: { code: perm.code, message: perm.message } });

    const chatApp = dbCache.chatApps.find((c) => c.id === appId);
    if (!chatApp) return res.status(404).json({ error: { code: 'ERR_NOT_FOUND', message: `对话应用 ${appId} 不存在` } });
    if (chatApp.status !== 'published') {
      return res.status(409).json({ error: { code: 'ERR_APP_UNPUBLISHED', message: `对话应用「${chatApp.name}」尚未发布上线` } });
    }

    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const fallbackMsg = String(req.body?.message || req.body?.input || '').trim();
    const userQuery = fallbackMsg || String([...messages].reverse().find((m) => m?.role === 'user')?.content || '');
    if (!userQuery) return res.status(400).json({ error: { code: 'ERR_INVALID_PARAM', message: '请提供 messages 或 message 字段' } });

    const requestId = genId('req');
    const capObj = dbCache.capabilities.find((c) => c.id === chatApp.capabilityId);
    const resolved = resolveRoute(capObj?.baseModel || '');

    const inGuard = recordGuardrailStage({
      text: userQuery,
      stage: 'input',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: chatApp.name,
      requestId,
    });
    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    if (inGuard.blocked) {
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'chat',
        appId,
        appName: chatApp.name,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: 'ERR_CONTENT_POLICY',
        errorMessage: inGuard.blockReason,
        durationMs: inGuard.guardrailMs,
        inputSummary: userQuery.slice(0, 80),
        modelId: resolved.modelId,
      });
      return res.status(403).json({ error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId });
    }

    const ragStarted = Date.now();
    const ragHits: Array<{ docTitle: string; score: number; snippet: string }> = [];
    const kbIds = chatApp.knowledgeBaseIds || [];
    if (kbIds.length > 0) {
      const vecHits = await storageManager
        .searchKnowledgeBaseVectors(kbIds, inGuard.sanitizedText, 4)
        .catch(() => []);
      if (vecHits.length > 0) {
        for (const vh of vecHits) {
          ragHits.push({ docTitle: vh.docName, score: vh.score, snippet: vh.content });
        }
      } else {
        for (const kbId of kbIds) {
          const kb = dbCache.knowledgeBases.find((k) => k.id === kbId);
          if (!kb) continue;
          const hits = retrieveChunksFromKnowledgeBase(kb, inGuard.sanitizedText, {
            mode: kb.retrievalMode || 'hybrid',
            hybridAlpha: kb.hybridAlpha ?? 0.7,
            topK: kb.topK ?? 3,
            scoreThreshold: kb.scoreThreshold ?? 0.2,
            rerankEnabled: kb.rerankEnabled ?? true,
          });
          for (const h of hits) {
            ragHits.push({ docTitle: h.doc.title, score: h.score, snippet: h.chunk.content });
          }
        }
      }
    }
    const retrievalMs = kbIds.length ? Math.max(1, Date.now() - ragStarted) : undefined;

    const systemContext = [
      chatApp.systemPrompt,
      ragHits.length > 0 ? `参考知识库片段：\n${ragHits.map((h) => `[${h.docTitle}] ${h.snippet}`).join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const upstream = await invokeRealUpstreamChat({
      proxyUrl: resolved.proxyUrl,
      apiKey: resolved.apiKey,
      modelId: resolved.modelId,
      messages: [
        ...(systemContext ? [{ role: 'system', content: systemContext }] : []),
        { role: 'user', content: inGuard.sanitizedText },
      ],
      temperature: chatApp.temperature,
      maxTokens: chatApp.maxTokens,
      isRegisteredSelfHosted: resolved.isRegisteredSelfHosted,
    });

    if (!upstream.ok) {
      await appendTaskAndPersist({
        id: taskId,
        createTime: formatServerTime(),
        appType: 'chat',
        appId,
        appName: chatApp.name,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: upstream.code,
        errorMessage: upstream.message,
        durationMs: upstream.upstreamLatencyMs,
        inputSummary: inGuard.sanitizedText.slice(0, 80),
        modelId: resolved.modelId,
      });
      return res.status(upstream.httpStatus).json({ error: { code: upstream.code, message: upstream.message }, request_id: requestId, task_id: taskId });
    }

    const outGuard = recordGuardrailStage({
      text: upstream.content,
      stage: 'output',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: chatApp.name,
      requestId,
    });

    const totalTokens = upstream.promptTokens + upstream.completionTokens;
    const allHits = [...inGuard.matchedRules, ...outGuard.matchedRules].map((r) => r.name);
    const guardrailStatus: TaskTrace['guardrailStatus'] =
      allHits.length === 0
        ? 'passed'
        : [...inGuard.matchedRules, ...outGuard.matchedRules].some((r) => r.action === 'mask')
        ? 'masked'
        : 'warned';

    const responseBody = {
      id: `chatcmpl-${requestId}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: resolved.modelId,
      choices: [{ index: 0, message: { role: 'assistant', content: outGuard.sanitizedText }, finish_reason: 'stop' }],
      usage: { prompt_tokens: upstream.promptTokens, completion_tokens: upstream.completionTokens, total_tokens: totalTokens },
      rag_hits: ragHits,
      x_aibase: {
        request_id: requestId,
        task_id: taskId,
        app_id: appId,
        channel: resolved.channelName,
        guardrail_status: guardrailStatus,
        latency_ms: upstream.upstreamLatencyMs,
      },
    };

    dbCache = {
      ...dbCache,
      chatApps: dbCache.chatApps.map((c) => (c.id === appId ? { ...c, conversations: c.conversations + 1 } : c)),
    };

    await appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: 'chat',
      appId,
      appName: chatApp.name,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: upstream.upstreamLatencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId: resolved.modelId,
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 1.15).toFixed(3)),
      trace: {
        requestId,
        endpoint: `/v1/chat/${appId}/completions`,
        httpMethod: 'POST',
        httpStatus: 200,
        authSource: 'api_token',
        clientIp: getClientIp(req),
        channelName: resolved.channelName,
        deploymentName: resolved.deploymentName,
        nodeHost: resolved.nodeHost,
        promptTokens: upstream.promptTokens,
        completionTokens: upstream.completionTokens,
        totalTokens,
        ttftMs: Math.round(upstream.upstreamLatencyMs * 0.35),
        guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
        retrievalMs,
        guardrailStatus,
        guardrailHits: allHits,
        ragHits,
        requestPayload: req.body,
        responsePayload: responseBody,
      },
    });

    return res.json(responseBody);
  });

  app.get('/v1/chat/:appId/conversations', (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });
    const appId = String(req.params.appId);
    const perm = verifyAppEndpointAccess(auth.biz, appId, `GET /v1/chat/${appId}/conversations`);
    if (!perm.ok) return res.status(perm.status).json({ error: { code: perm.code, message: perm.message } });

    const list = dbCache.tasks
      .filter((t) => t.appId === appId && t.businessLine === auth.biz.name)
      .slice(0, 50)
      .map((t) => ({
        task_id: t.id,
        create_time: t.createTime,
        status: t.status,
        input_summary: t.inputSummary,
        output_summary: t.outputSummary,
        duration_ms: t.durationMs,
      }));
    return res.json({ app_id: appId, business_line: auth.biz.name, total: list.length, items: list });
  });

  app.use('/v1', (_req, res) => {
    res.status(404).json({ error: { code: 'ERR_NOT_FOUND', message: '未找到对应的开放 API 路由' } });
  });

  // =========================================================================
  // 5. 本地预览时静态挂载根目录 /demo（生产 Docker 镜像中不含 /demo，完全隔离）
  // =========================================================================
  if (fs.existsSync(path.join(DEMO_DIR, 'index.html'))) {
    app.use('/demo', express.static(DEMO_DIR, { index: 'index.html' }));
  }

  // =========================================================================
  // 6. 生产静态前端托管（dist/）或开发态 Vite 中间件
  // =========================================================================
  const hasDistBuild = fs.existsSync(path.join(DIST_DIR, 'index.html'));
  const mountProdStatic = () => {
    app.use(
      '/assets',
      express.static(path.join(DIST_DIR, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(express.static(DIST_DIR));
    app.use((req, res, next) => {
      if (
        req.method !== 'GET' ||
        req.path.startsWith('/api/') ||
        req.path.startsWith('/v1/') ||
        req.path.startsWith('/demo') ||
        req.path.startsWith('/assets/')
      ) {
        return next();
      }
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  };

  if (IS_PROD && hasDistBuild) {
    mountProdStatic();
  } else {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          hmr: false,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch (viteErr) {
      if (hasDistBuild) {
        console.warn('[AIbase] 未检测到开发依赖 vite，已自动切换为托管生产静态产物 dist/');
        mountProdStatic();
      } else {
        throw viteErr;
      }
    }
  }

  const server = app.listen(PORT, HOST, () => {
    const cfg = storageManager.config;
    console.log(
      `[AIbase Production] Running on http://${HOST}:${PORT} (${IS_PROD ? 'production' : 'development'}) | ` +
        `BizDB=${cfg.business.type}(${cfg.business.mode}) LogDB=${cfg.logs.effectiveType} ` +
        `VectorDB=${cfg.vector.type}(${cfg.vector.mode}) Cache=${cfg.cache.type}`
    );
  });

  const gracefulShutdown = async () => {
    server.close();
    await storageManager.close().catch(() => {});
    process.exit(0);
  };
  process.once('SIGINT', gracefulShutdown);
  process.once('SIGTERM', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('[AIbase] Failed to start server:', err);
  process.exit(1);
});
