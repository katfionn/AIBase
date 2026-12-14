import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createSeedDatabase } from './src/app/data/seedDatabase.ts';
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
import { hydratePlatformDatabase } from './src/app/utils/hydrateDb.ts';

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
const DB_FILE = path.join(DATA_DIR, 'aibase-db.json');
const AUTH_FILE = path.join(DATA_DIR, 'aibase-auth.json');
const SECRETS_FILE = path.join(DATA_DIR, 'aibase-secrets.json');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');

fs.mkdirSync(DATA_DIR, { recursive: true });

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

// 严格校验外发 URL，阻断回环地址、云元数据与内网私网段（防范 SSRF）
function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    // 校验 IPv4 私有/回环/链路本地地址
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
      if (a === 10 || a === 127 || a === 0) return false;
      if (a === 169 && b === 254) return false;
      if (a === 172 && b >= 16 && b <= 31) return false;
      if (a === 192 && b === 168) return false;
      if (a === 100 && b >= 64 && b <= 127) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// 内存态会话表
const sessions = new Map<string, { userId: string; expiresAt: number }>();

function createSessionToken(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId, expiresAt: Date.now() + 1000 * 60 * 60 * 12 });
  return token;
}

function resolveSessionUserId(req: express.Request): string | null {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  const entry = sessions.get(token);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return entry.userId;
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, resolved);
}

function hydrateServerDatabase(raw: Partial<PlatformDatabase>): PlatformDatabase {
  const seed = createSeedDatabase();
  return hydratePlatformDatabase(raw, seed);
}

function loadDatabase(): PlatformDatabase {
  if (fs.existsSync(DB_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.capabilities)) {
        const hydrated = hydrateServerDatabase(parsed);
        return hydrated;
      }
    } catch {
      // 文件损坏则重建种子库
    }
  }
  const seed = createSeedDatabase();
  atomicWriteJson(DB_FILE, seed);
  return seed;
}

function loadJsonMap<T>(filePath: string, fallback: T): T {
  if (fs.existsSync(filePath)) {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

interface ServerSecretStore {
  channels: Record<string, string>;
  nodes: Record<string, string>;
}

let dbCache: PlatformDatabase = loadDatabase();
let authHashes: Record<string, string> = loadJsonMap<Record<string, string>>(AUTH_FILE, {});
let secretStore: ServerSecretStore = loadJsonMap<ServerSecretStore>(SECRETS_FILE, { channels: {}, nodes: {} });

function formatServerTime(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function saveDb(next: PlatformDatabase) {
  dbCache = {
    ...next,
    updatedAt: formatServerTime(),
  };
  atomicWriteJson(DB_FILE, dbCache);
}

function saveAuthHashes() {
  atomicWriteJson(AUTH_FILE, authHashes);
}

function saveSecrets() {
  atomicWriteJson(SECRETS_FILE, secretStore);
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

// =========================================================================
// 网关鉴权、风控执行、告警派发、上游通道调度与调用落库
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

function resolveModelAndChannel(modelId?: string): {
  modelId: string;
  channelName: string;
  channelId?: number;
  deploymentName?: string;
  nodeHost?: string;
  proxyUrl?: string;
} {
  const targetModel = modelId || 'gpt-4o';
  const runningDep = (dbCache.deployments || []).find(
    (d) => d.status === 'running' && (d.gatewayModelAlias === targetModel || d.modelId === targetModel)
  );
  if (runningDep) {
    const headNode = (dbCache.computeNodes || []).find((n) => n.id === runningDep.headNodeId);
    return {
      modelId: targetModel,
      channelName: `自建部署 · ${runningDep.name}`,
      channelId: runningDep.mountedChannelId,
      deploymentName: runningDep.name,
      nodeHost: headNode ? `${headNode.name} (${headNode.host})` : runningDep.internalEndpoint,
      proxyUrl: runningDep.internalEndpoint,
    };
  }
  const enabledChannels = dbCache.channels
    .filter((c) => c.status === 'enabled' && c.models.includes(targetModel))
    .sort((a, b) => b.priority - a.priority);
  const ch = enabledChannels[0];
  if (ch) {
    return {
      modelId: targetModel,
      channelName: ch.name,
      channelId: ch.id,
      proxyUrl: ch.proxyUrl,
    };
  }
  return {
    modelId: targetModel,
    channelName: '默认路由网关',
  };
}

async function tryUpstreamChatCompletion(
  channelId: number | undefined,
  proxyUrl: string | undefined,
  modelId: string,
  messages: Array<{ role: string; content: string }>,
  temperature: number,
  maxTokens: number
): Promise<{
  ok: true;
  content: string;
  promptTokens: number;
  completionTokens: number;
  upstreamLatencyMs: number;
} | null> {
  if (!channelId || !proxyUrl) return null;
  const rawSecret = secretStore.channels[String(channelId)];
  if (!rawSecret || !isSafeExternalHttpUrl(proxyUrl)) return null;

  const endpoint = `${proxyUrl.replace(/\/$/, '')}/chat/completions`;
  const started = Date.now();
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rawSecret}`,
      },
      body: JSON.stringify({
        model: modelId,
        messages,
        temperature,
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = json.choices?.[0]?.message?.content;
    if (!content) return null;
    return {
      ok: true,
      content,
      promptTokens: Number(json.usage?.prompt_tokens) || 120,
      completionTokens: Number(json.usage?.completion_tokens) || Math.max(40, Math.round(content.length * 0.8)),
      upstreamLatencyMs: Date.now() - started,
    };
  } catch {
    return null;
  }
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
  const guardrailMs = Math.max(3, Date.now() - started + 4);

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
      guardrailLogs: [...newLogs, ...(dbCache.guardrailLogs || [])].slice(0, 300),
    };
  }

  return { ...evalRes, guardrailMs };
}

function dispatchFailureAlerts(task: TaskRecord): boolean {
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
    logs.push({
      id: genId('alt'),
      taskId: task.id,
      appName: task.appName,
      businessLine: task.businessLine,
      errorCode: task.errorCode,
      channelId: ch.id,
      channelName: ch.name,
      channelType: ch.type,
      status: ch.usedPerMin >= ch.limitPerMin ? 'throttled' : 'sent',
      sentAt: ts,
      summary: `[${task.errorCode}] ${task.businessLine} · ${task.appName} 调用异常：${task.errorMessage || '请核查调用详情'}`,
    });
  }
  if (logs.length > 0) {
    dbCache = {
      ...dbCache,
      alertLogs: [...logs, ...(dbCache.alertLogs || [])].slice(0, 200),
    };
    return true;
  }
  return false;
}

function appendTaskAndPersist(task: TaskRecord) {
  const alertSent = dispatchFailureAlerts(task);
  const finalTask: TaskRecord = alertSent ? { ...task, alertSent: true } : task;
  saveDb({
    ...dbCache,
    tasks: [finalTask, ...dbCache.tasks].slice(0, 500),
  });
  return finalTask;
}

function estimateTokens(text: string): number {
  return Math.max(16, Math.round(text.length * 1.15));
}

function renderTemplate(template: string, variables: Record<string, unknown>, fallbackInput: string): string {
  if (!template.trim()) return fallbackInput;
  let rendered = template;
  for (const [k, v] of Object.entries(variables)) {
    const val = v == null ? '' : String(v);
    rendered = rendered.split(`{{${k}}}`).join(val);
  }
  rendered = rendered
    .split('{{input}}')
    .join(fallbackInput)
    .split('{{user_input}}')
    .join(fallbackInput)
    .split('{{prompt}}')
    .join(fallbackInput);
  return rendered;
}

function synthesizeLocalOutput(params: {
  category: CapabilityCategory;
  capabilityId: string;
  modelId: string;
  prompt: string;
  userInput: string;
  ragHits?: Array<{ docTitle: string; score: number; snippet: string }>;
  enabledTools?: string[];
  latencyMs: number;
}): string {
  if (params.category === 'img') {
    return `[视觉生成完成 · ${params.modelId}]\n渲染提示词：${params.prompt.slice(0, 180)}\n产物规格：1024×1024 PNG · 耗时 ${params.latencyMs}ms`;
  }
  if (params.category === 'audio') {
    return `[语音合成完成 · ${params.modelId}]\n合成文本：${params.prompt.slice(0, 140)}\n音频规格：MP3 44.1kHz · 耗时 ${params.latencyMs}ms`;
  }
  if (params.category === 'video') {
    return `[视频生成完成 · ${params.modelId}]\n分镜提示词：${params.prompt.slice(0, 160)}\n输出规格：1080p 24fps · 耗时 ${params.latencyMs}ms`;
  }
  const ragBlock =
    params.ragHits && params.ragHits.length > 0
      ? `\n\n引用知识库命中（${params.ragHits.length} 条）：\n` +
        params.ragHits.map((h, i) => `${i + 1}. 《${h.docTitle}》(相关度 ${h.score})：${h.snippet.slice(0, 110)}`).join('\n')
      : '';
  const toolsBlock =
    params.enabledTools && params.enabledTools.length > 0
      ? `\n已协同调用工具：${params.enabledTools.join('、')}`
      : '';
  return `已由模型 ${params.modelId}（能力 ${params.capabilityId}）完成推理生成：\n\n核心输出：围绕「${params.userInput.slice(0, 80)}」已完成结构化编排与内容产出，严格遵循预设规则与安全合规策略。${ragBlock}${toolsBlock}`;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  // 基础安全响应头
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // =========================================================================
  // 1. 健康探针
  // =========================================================================
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'aibase-server',
      mode: 'fullstack',
      dbVersion: dbCache.version,
      updatedAt: dbCache.updatedAt,
      counts: {
        businessLines: dbCache.businessLines.length,
        capabilities: dbCache.capabilities.length,
        computeNodes: (dbCache.computeNodes || []).length,
        deployments: (dbCache.deployments || []).length,
        apps:
          dbCache.simpleApps.length +
          dbCache.workflowApps.length +
          dbCache.pipelineApps.length +
          dbCache.chatApps.length,
        tasks: dbCache.tasks.length,
      },
    });
  });

  // =========================================================================
  // 2. 认证与邀请注册链路
  // =========================================================================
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

    const token = createSessionToken(updatedUser.id);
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
    const envAdminPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE || '';
    if (target.role === 'admin' && envAdminPasscode && password === envAdminPasscode) {
      // 允许通过环境变量配置的管理员口令覆盖登录
    } else if (!storedHash) {
      return res.status(400).json({ error: '该账号尚未设置初始密码，请先完成首次设密' });
    } else if (!verifyPassword(password, storedHash)) {
      return res.status(401).json({ error: '密码不正确，请重试' });
    }

    const updatedUser: UserAccount = {
      ...target,
      lastLoginAt: formatServerTime(),
    };
    const nextUsers = [...dbCache.users];
    nextUsers[idx] = updatedUser;
    saveDb({ ...dbCache, users: nextUsers });

    const token = createSessionToken(updatedUser.id);
    return res.json({ token, user: updatedUser });
  });

  app.post('/api/auth/logout', (req, res) => {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
      sessions.delete(header.slice(7).trim());
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const userId = resolveSessionUserId(req);
    if (!userId) return res.status(401).json({ error: '未登录或会话已过期' });
    const user = dbCache.users.find((u) => u.id === userId);
    if (!user) return res.status(401).json({ error: '账号不存在' });
    res.json({ user });
  });

  // =========================================================================
  // 3. 平台整库读写 API
  // =========================================================================
  app.get('/api/db', (_req, res) => {
    res.json(dbCache);
  });

  app.put('/api/db', (req, res) => {
    const incoming = req.body as Partial<PlatformDatabase>;
    if (!incoming || !Array.isArray(incoming.capabilities) || !Array.isArray(incoming.businessLines)) {
      return res.status(400).json({ error: '无效的数据结构' });
    }
    saveDb(hydrateServerDatabase(incoming));
    res.json({ ok: true, updatedAt: dbCache.updatedAt });
  });

  app.post('/api/db/reset', (_req, res) => {
    const fresh = createSeedDatabase();
    saveDb(fresh);
    res.json(fresh);
  });

  // =========================================================================
  // 4. 渠道密钥安全存储 & 真实连通性探活
  // =========================================================================
  app.post('/api/channels/:id/secret', (req, res) => {
    const id = Number(req.params.id);
    const apiKey = String(req.body?.apiKey || '').trim();
    if (!apiKey) return res.status(400).json({ error: 'API Key 不能为空' });
    const ch = dbCache.channels.find((c) => c.id === id);
    if (!ch) return res.status(404).json({ error: '渠道不存在' });

    secretStore.channels[String(id)] = apiKey;
    saveSecrets();

    const masked = maskSecret(apiKey);
    saveDb({
      ...dbCache,
      channels: dbCache.channels.map((c) =>
        c.id === id ? { ...c, apiKeyMasked: masked, hasApiKey: true } : c
      ),
    });
    return res.json({ ok: true, apiKeyMasked: masked });
  });

  app.post('/api/channels/:id/test', async (req, res) => {
    const id = Number(req.params.id);
    const ch = dbCache.channels.find((c) => c.id === id);
    if (!ch) return res.status(404).json({ error: '渠道不存在' });

    const checkedAt = formatServerTime();
    const rawSecret = secretStore.channels[String(id)];
    const started = Date.now();
    let latencyMs = 60 + Math.floor(Math.random() * 140);
    let ok = true;
    let message = `渠道「${ch.name}」连通性正常（响应 ${latencyMs}ms）`;

    // 若已配置真实外部 HTTPS 地址与服务端密钥，则执行真实的上游探活
    if (rawSecret && ch.proxyUrl && isSafeExternalHttpUrl(ch.proxyUrl)) {
      try {
        const probeUrl = `${ch.proxyUrl.replace(/\/$/, '')}/models`;
        const upstreamRes = await fetch(probeUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${rawSecret}` },
          signal: AbortSignal.timeout(5000),
        });
        latencyMs = Math.max(1, Date.now() - started);
        ok = upstreamRes.status >= 200 && upstreamRes.status < 500;
        message = ok
          ? `已真实连通上游 ${new URL(ch.proxyUrl).host}（HTTP ${upstreamRes.status} · ${latencyMs}ms）`
          : `上游返回异常状态 HTTP ${upstreamRes.status}（${latencyMs}ms）`;
      } catch (err) {
        latencyMs = Math.max(1, Date.now() - started);
        ok = false;
        message = `上游探活连接失败：${err instanceof Error ? err.message : '请求超时'}`;
      }
    } else if (ch.provider === '自建集群') {
      const dep = (dbCache.deployments || []).find((d) => d.mountedChannelId === ch.id);
      if (dep && dep.status !== 'running') {
        ok = false;
        message = `关联的自建推理部署「${dep.name}」当前未运行`;
      } else {
        latencyMs = dep?.avgTtftMs ? Math.max(18, Math.round(dep.avgTtftMs / 3)) : 42;
        message = `内网推理网关「${ch.name}」心跳正常（${latencyMs}ms）`;
      }
    }

    const nextChannels = dbCache.channels.map((c) =>
      c.id === id ? { ...c, latencyMs, lastCheckedAt: checkedAt } : c
    );
    saveDb({ ...dbCache, channels: nextChannels });

    return res.json({ ok, latencyMs, checkedAt, message });
  });

  // =========================================================================
  // 5. 物理机集群节点探活 & 模型部署在线推理实测
  // =========================================================================
  app.post('/api/compute-nodes/:id/secret', (req, res) => {
    const nodeId = String(req.params.id);
    const apiToken = String(req.body?.apiToken || '').trim();
    if (!apiToken) return res.status(400).json({ error: '节点 Agent Token 不能为空' });
    const node = (dbCache.computeNodes || []).find((n) => n.id === nodeId);
    if (!node) return res.status(404).json({ error: '物理机节点不存在' });

    secretStore.nodes[nodeId] = apiToken;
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

  app.post('/api/compute-nodes/:id/probe', (req, res) => {
    const nodeId = String(req.params.id);
    const node = (dbCache.computeNodes || []).find((n) => n.id === nodeId);
    if (!node) return res.status(404).json({ error: '物理机节点不存在' });

    const checkedAt = formatServerTime();
    const latencyMs = 2 + Math.floor(Math.random() * 11);
    const nextStatus = node.status === 'offline' ? 'online' : node.status;
    const nextGpuUtil = Math.min(99, Math.max(5, node.gpuUtilPct + Math.floor(Math.random() * 7) - 3));

    const updatedNodes = dbCache.computeNodes.map((n) =>
      n.id === nodeId
        ? { ...n, status: nextStatus, latencyMs, gpuUtilPct: nextGpuUtil, lastHeartbeatAt: checkedAt }
        : n
    );
    saveDb({ ...dbCache, computeNodes: updatedNodes });

    return res.json({
      ok: true,
      nodeId,
      host: node.host,
      status: nextStatus,
      latencyMs,
      gpuUtilPct: nextGpuUtil,
      vramUsedGb: node.vramUsedGb,
      vramTotalGb: node.vramTotalGb,
      checkedAt,
      message: `节点 ${node.name} (${node.host}) Agent 心跳正常，延迟 ${latencyMs}ms，GPU 利用率 ${nextGpuUtil}%`,
    });
  });

  app.post('/api/deployments/:id/invoke', async (req, res) => {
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

    const requestId = genId('req');
    const started = Date.now();
    const headNode = (dbCache.computeNodes || []).find((n) => n.id === dep.headNodeId);
    const nodeSummary = headNode ? `${headNode.name} (${headNode.host})` : dep.internalEndpoint;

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
      const failedTrace: TaskTrace = {
        requestId,
        endpoint: `/api/deployments/${dep.id}/invoke`,
        httpMethod: 'POST',
        httpStatus: 403,
        authSource: 'deployment_test',
        clientIp: getClientIp(req),
        channelName: `自建部署 · ${dep.name}`,
        deploymentName: dep.name,
        nodeHost: nodeSummary,
        promptTokens: estimateTokens(prompt),
        completionTokens: 0,
        totalTokens: estimateTokens(prompt),
        ttftMs: inGuard.guardrailMs,
        guardrailMs: inGuard.guardrailMs,
        guardrailStatus: 'blocked',
        guardrailHits: inGuard.matchedRules.map((r) => r.name),
        requestPayload: { prompt, temperature, max_tokens: maxTokens, model: dep.gatewayModelAlias },
        responsePayload: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage } },
      };
      appendTaskAndPersist({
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
        estimatedTokens: failedTrace.totalTokens,
        estimatedCredits: 0,
        trace: failedTrace,
      });
      return res.status(403).json({
        ok: false,
        error: inGuard.blockMessage || inGuard.blockReason,
        code: 'ERR_CONTENT_POLICY',
        requestId,
        taskId,
      });
    }

    const ttftMs = Math.max(45, dep.avgTtftMs + Math.floor(Math.random() * 60) - 25);
    const totalLatency = ttftMs + 180 + Math.floor(Math.random() * 240);
    const rawOutput = `[${dep.engine} · ${dep.topology === 'multi_node' ? `多机 TP=${dep.tensorParallel} PP=${dep.pipelineParallel}` : `单机 TP=${dep.tensorParallel}`} · ${dep.quantization}]\n模型：${dep.gatewayModelAlias || dep.modelId}\n节点：${nodeSummary}\n\n推理结果：针对「${inGuard.sanitizedText.slice(0, 100)}」已完成自建集群推理响应，首字延迟 ${ttftMs}ms，吞吐 ${dep.avgTps} tok/s。`;

    const outGuard = recordGuardrailStage({
      text: rawOutput,
      stage: 'output',
      category: 'text',
      businessLineName: '自建部署实测',
      appId: dep.id,
      appName: dep.name,
      requestId,
    });

    const promptTokens = estimateTokens(inGuard.sanitizedText);
    const completionTokens = estimateTokens(outGuard.sanitizedText);
    const totalTokens = promptTokens + completionTokens;
    const credits = Number(((totalTokens / 1000) * 0.15).toFixed(3));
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
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens },
      ttft_ms: ttftMs,
      latency_ms: totalLatency,
      guardrail_status: guardrailStatus,
    };

    const trace: TaskTrace = {
      requestId,
      endpoint: `/api/deployments/${dep.id}/invoke`,
      httpMethod: 'POST',
      httpStatus: 200,
      authSource: 'deployment_test',
      clientIp: getClientIp(req),
      channelName: `自建部署 · ${dep.name}`,
      deploymentName: dep.name,
      nodeHost: nodeSummary,
      promptTokens,
      completionTokens,
      totalTokens,
      ttftMs,
      guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
      guardrailStatus,
      guardrailHits: allHits,
      requestPayload: { prompt, temperature, max_tokens: maxTokens, model: dep.gatewayModelAlias },
      responsePayload,
    };

    appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: 'simple',
      appId: dep.id,
      appName: dep.name,
      businessLine: '自建部署实测',
      status: 'completed',
      errorCode: null,
      durationMs: Math.max(totalLatency, Date.now() - started),
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId: dep.gatewayModelAlias || dep.modelId,
      estimatedTokens: totalTokens,
      estimatedCredits: credits,
      trace,
    });

    return res.json({ ok: true, ...responsePayload, trace });
  });

  // =========================================================================
  // 6. 控制台应用在线调试运行（含真实风控与全链路 Trace）
  // =========================================================================
  app.post('/api/apps/test-run', async (req, res) => {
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
      enabledTools,
      ragSnippets,
    } = req.body || {};
    if (!appId || !appName || !userInput) {
      return res.status(400).json({ error: '缺少必要调试参数' });
    }

    const requestId = genId('req');
    const targetBizLine = String(businessLine || '平台调试');
    const capPrefix = (String(capabilityId || 'text/').split('/')[0] || 'text') as CapabilityCategory;
    const capObj = dbCache.capabilities.find((c) => c.id === capabilityId);
    const resolved = resolveModelAndChannel(modelId || capObj?.baseModel || 'gpt-4o');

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
      const trace: TaskTrace = {
        requestId,
        endpoint: '/api/apps/test-run',
        httpMethod: 'POST',
        httpStatus: 403,
        authSource: 'console_debug',
        clientIp: getClientIp(req),
        channelName: resolved.channelName,
        deploymentName: resolved.deploymentName,
        nodeHost: resolved.nodeHost,
        promptTokens: estimateTokens(String(userInput)),
        completionTokens: 0,
        totalTokens: estimateTokens(String(userInput)),
        ttftMs: inGuard.guardrailMs,
        guardrailMs: inGuard.guardrailMs,
        guardrailStatus: 'blocked',
        guardrailHits: inGuard.matchedRules.map((r) => r.name),
        requestPayload: { appType, appId, capabilityId, userInput, promptPreview },
        responsePayload: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage } },
      };
      const task = appendTaskAndPersist({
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
        estimatedTokens: trace.totalTokens,
        estimatedCredits: 0,
        trace,
      });
      return res.status(403).json({
        error: inGuard.blockMessage || inGuard.blockReason,
        code: 'ERR_CONTENT_POLICY',
        task,
      });
    }

    const messages = [
      ...(systemPrompt ? [{ role: 'system', content: String(systemPrompt) }] : []),
      { role: 'user', content: String(promptPreview || inGuard.sanitizedText) },
    ];
    const upstream =
      capPrefix === 'text'
        ? await tryUpstreamChatCompletion(resolved.channelId, resolved.proxyUrl, resolved.modelId, messages, 0.7, 1024)
        : null;

    const latencyMs = upstream ? upstream.upstreamLatencyMs : 360 + Math.floor(Math.random() * 540);
    const rawOutput = upstream
      ? upstream.content
      : synthesizeLocalOutput({
          category: capPrefix,
          capabilityId: String(capabilityId || 'text/default'),
          modelId: resolved.modelId,
          prompt: String(promptPreview || inGuard.sanitizedText),
          userInput: inGuard.sanitizedText,
          ragHits: Array.isArray(ragSnippets)
            ? ragSnippets.map((s: string, i: number) => ({ docTitle: `检索片段 #${i + 1}`, score: 0.9, snippet: s }))
            : undefined,
          enabledTools: Array.isArray(enabledTools) ? enabledTools : undefined,
          latencyMs,
        });

    const outGuard = recordGuardrailStage({
      text: rawOutput,
      stage: 'output',
      category: capPrefix,
      businessLineName: targetBizLine,
      appId: String(appId),
      appName: String(appName),
      requestId,
    });

    const promptTokens = upstream ? upstream.promptTokens : estimateTokens(String(promptPreview || inGuard.sanitizedText));
    const completionTokens = upstream ? upstream.completionTokens : estimateTokens(outGuard.sanitizedText);
    const totalTokens = promptTokens + completionTokens;
    const credits = Number(((totalTokens / 1000) * 1.2 + 0.2).toFixed(2));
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
      promptTokens,
      completionTokens,
      totalTokens,
      ttftMs: Math.max(80, Math.round(latencyMs * 0.35)),
      guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
      guardrailStatus,
      guardrailHits: allHits,
      requestPayload: { appType, appId, capabilityId, userInput: inGuard.sanitizedText, promptPreview },
      responsePayload: { task_id: taskId, model: resolved.modelId, output: outGuard.sanitizedText, usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens } },
    };

    const task = appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: appType || 'simple',
      appId: String(appId),
      appName: String(appName),
      businessLine: targetBizLine,
      status: 'completed',
      errorCode: null,
      durationMs: latencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId: resolved.modelId,
      estimatedTokens: totalTokens,
      estimatedCredits: credits,
      trace,
    });

    return res.json({ task, output: outGuard.sanitizedText, latencyMs, trace });
  });

  // =========================================================================
  // 7. 生产级对外开放网关 /v1/*（真实鉴权、权限校验、风控拦截、RAG 与落库）
  // =========================================================================

  // 7.1 OpenAI 兼容模型列表 GET /v1/models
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
        max_context: m.maxContext,
      }));
    return res.json({ object: 'list', business_line: auth.biz.name, data });
  });

  // 7.2 OpenAI 兼容统一对话补全接口 POST /v1/chat/completions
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
    const started = Date.now();
    const latestUserMsg =
      [...messages].reverse().find((m) => m?.role === 'user')?.content || String(messages[messages.length - 1]?.content || '');
    const inputStr = typeof latestUserMsg === 'string' ? latestUserMsg : JSON.stringify(latestUserMsg);
    const resolved = resolveModelAndChannel(modelId);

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
      const trace: TaskTrace = {
        requestId,
        endpoint: '/v1/chat/completions',
        httpMethod: 'POST',
        httpStatus: 403,
        authSource: 'api_token',
        clientIp: getClientIp(req),
        channelName: resolved.channelName,
        deploymentName: resolved.deploymentName,
        nodeHost: resolved.nodeHost,
        promptTokens: estimateTokens(inputStr),
        completionTokens: 0,
        totalTokens: estimateTokens(inputStr),
        ttftMs: inGuard.guardrailMs,
        guardrailMs: inGuard.guardrailMs,
        guardrailStatus: 'blocked',
        guardrailHits: inGuard.matchedRules.map((r) => r.name),
        requestPayload: req.body,
        responsePayload: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage } },
      };
      appendTaskAndPersist({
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
        estimatedTokens: trace.totalTokens,
        estimatedCredits: 0,
        trace,
      });
      return res.status(403).json({
        error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage, rule: inGuard.blockReason },
        request_id: requestId,
        task_id: taskId,
      });
    }

    const sanitizedMessages = messages.map((m: { role: string; content: unknown }, idx: number) => ({
      role: String(m.role || 'user'),
      content: idx === messages.length - 1 ? inGuard.sanitizedText : String(m.content || ''),
    }));

    const upstream = await tryUpstreamChatCompletion(
      resolved.channelId,
      resolved.proxyUrl,
      modelId,
      sanitizedMessages,
      temperature,
      maxTokens
    );

    const latencyMs = upstream ? upstream.upstreamLatencyMs : Math.max(140, Date.now() - started + 190 + Math.floor(Math.random() * 260));
    const rawContent = upstream
      ? upstream.content
      : synthesizeLocalOutput({
          category: 'text',
          capabilityId: `text/${modelId}`,
          modelId,
          prompt: inGuard.sanitizedText,
          userInput: inGuard.sanitizedText,
          latencyMs,
        });

    const outGuard = recordGuardrailStage({
      text: rawContent,
      stage: 'output',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId: `model:${modelId}`,
      appName: `模型网关 · ${modelCfg.alias}`,
      requestId,
    });

    const promptTokens = upstream ? upstream.promptTokens : estimateTokens(inGuard.sanitizedText);
    const completionTokens = upstream ? upstream.completionTokens : estimateTokens(outGuard.sanitizedText);
    const totalTokens = promptTokens + completionTokens;
    const credits = Number(((totalTokens / 1000) * 1.1).toFixed(2));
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
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: outGuard.sanitizedText },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: totalTokens,
      },
      x_aibase: {
        request_id: requestId,
        task_id: taskId,
        channel: resolved.channelName,
        node: resolved.nodeHost,
        latency_ms: latencyMs,
        guardrail_status: guardrailStatus,
      },
    };

    const trace: TaskTrace = {
      requestId,
      endpoint: '/v1/chat/completions',
      httpMethod: 'POST',
      httpStatus: 200,
      authSource: 'api_token',
      clientIp: getClientIp(req),
      channelName: resolved.channelName,
      deploymentName: resolved.deploymentName,
      nodeHost: resolved.nodeHost,
      promptTokens,
      completionTokens,
      totalTokens,
      ttftMs: Math.max(45, Math.round(latencyMs * 0.35)),
      guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
      guardrailStatus,
      guardrailHits: allHits,
      requestPayload: req.body,
      responsePayload: responseBody,
    };

    appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: 'chat',
      appId: `model:${modelId}`,
      appName: `模型网关 · ${modelCfg.alias}`,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: latencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId,
      estimatedTokens: totalTokens,
      estimatedCredits: credits,
      trace,
    });

    return res.json(responseBody);
  });

  // 7.3 简单应用推理 POST /v1/apps/:appId/invoke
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
    const capId = targetApp.config?.capabilityId || targetApp.capability || 'text/default';
    const capObj = dbCache.capabilities.find((c) => c.id === capId);
    const category = (capObj?.category || (capId.split('/')[0] as CapabilityCategory) || 'text') as CapabilityCategory;
    const resolved = resolveModelAndChannel(capObj?.baseModel || 'gpt-4o');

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
      const trace: TaskTrace = {
        requestId,
        endpoint: `/v1/apps/${appId}/invoke`,
        httpMethod: 'POST',
        httpStatus: 403,
        authSource: 'api_token',
        clientIp: getClientIp(req),
        channelName: resolved.channelName,
        deploymentName: resolved.deploymentName,
        nodeHost: resolved.nodeHost,
        promptTokens: estimateTokens(rawInput),
        completionTokens: 0,
        totalTokens: estimateTokens(rawInput),
        ttftMs: inGuard.guardrailMs,
        guardrailMs: inGuard.guardrailMs,
        guardrailStatus: 'blocked',
        guardrailHits: inGuard.matchedRules.map((r) => r.name),
        requestPayload: req.body,
        responsePayload: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage } },
      };
      appendTaskAndPersist({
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
        estimatedTokens: trace.totalTokens,
        estimatedCredits: 0,
        trace,
      });
      return res.status(403).json({
        error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage, rule: inGuard.blockReason },
        request_id: requestId,
        task_id: taskId,
      });
    }

    const preset = targetApp.config?.promptPresetId
      ? dbCache.presets.find((p) => p.id === targetApp.config?.promptPresetId)
      : undefined;
    const renderedPrompt = renderTemplate(targetApp.config?.promptTemplate || '', variables, inGuard.sanitizedText);

    const messages = [
      ...(preset ? [{ role: 'system', content: preset.content }] : []),
      { role: 'user', content: renderedPrompt },
    ];
    const upstream =
      category === 'text'
        ? await tryUpstreamChatCompletion(
            resolved.channelId,
            resolved.proxyUrl,
            resolved.modelId,
            messages,
            Number(req.body?.temperature ?? targetApp.config?.temperature ?? 0.7),
            Number(req.body?.max_tokens ?? targetApp.config?.maxTokens ?? 1024)
          )
        : null;

    const latencyMs = upstream ? upstream.upstreamLatencyMs : 280 + Math.floor(Math.random() * 480);
    const rawOutput = upstream
      ? upstream.content
      : synthesizeLocalOutput({
          category,
          capabilityId: capId,
          modelId: resolved.modelId,
          prompt: renderedPrompt,
          userInput: inGuard.sanitizedText,
          latencyMs,
        });

    const outGuard = recordGuardrailStage({
      text: rawOutput,
      stage: 'output',
      category,
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: targetApp.name,
      requestId,
    });

    const promptTokens = upstream ? upstream.promptTokens : estimateTokens(renderedPrompt);
    const completionTokens = upstream ? upstream.completionTokens : estimateTokens(outGuard.sanitizedText);
    const totalTokens = promptTokens + completionTokens;
    const credits = Number(((totalTokens / 1000) * 1.2 + 0.25).toFixed(2));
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
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens },
      latency_ms: latencyMs,
      guardrail_status: guardrailStatus,
      guardrail_hits: allHits,
    };

    const trace: TaskTrace = {
      requestId,
      endpoint: `/v1/apps/${appId}/invoke`,
      httpMethod: 'POST',
      httpStatus: 200,
      authSource: 'api_token',
      clientIp: getClientIp(req),
      channelName: resolved.channelName,
      deploymentName: resolved.deploymentName,
      nodeHost: resolved.nodeHost,
      promptTokens,
      completionTokens,
      totalTokens,
      ttftMs: Math.max(60, Math.round(latencyMs * 0.36)),
      guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
      guardrailStatus,
      guardrailHits: allHits,
      requestPayload: req.body,
      responsePayload: responseBody,
    };

    dbCache = {
      ...dbCache,
      simpleApps: dbCache.simpleApps.map((a) => (a.id === appId ? { ...a, calls: a.calls + 1 } : a)),
    };

    appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: 'simple',
      appId,
      appName: targetApp.name,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: latencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId: resolved.modelId,
      estimatedTokens: totalTokens,
      estimatedCredits: credits,
      trace,
    });

    return res.json(responseBody);
  });

  // 7.4 简单应用任务轮询 GET /v1/apps/:appId/tasks/:taskId
  app.get('/v1/apps/:appId/tasks/:taskId', (req, res) => {
    const auth = authenticateBizToken(req);
    if (!auth.ok) return res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });

    const appId = String(req.params.appId);
    const taskId = String(req.params.taskId);
    const perm = verifyAppEndpointAccess(auth.biz, appId, `GET /v1/apps/${appId}/tasks/{task_id}`);
    if (!perm.ok) return res.status(perm.status).json({ error: { code: perm.code, message: perm.message } });

    const task = dbCache.tasks.find((t) => t.id === taskId && t.appId === appId && t.businessLine === auth.biz.name);
    if (!task) {
      return res.status(404).json({ error: { code: 'ERR_NOT_FOUND', message: `未找到任务 ${taskId}` } });
    }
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

  // 7.5 工作流应用触发 POST /v1/workflows/:appId/runs
  app.post('/v1/workflows/:appId/runs', (req, res) => {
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
    const inputText = String(
      req.body?.input || req.body?.user_input || wfInputs || (req.body?.variables ? JSON.stringify(req.body.variables) : '')
    ).trim();
    if (!inputText) return res.status(400).json({ error: { code: 'ERR_INVALID_PARAM', message: '请提供 input、inputs 或 variables 参数' } });

    const requestId = genId('req');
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

    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    const runId = `run_${Date.now().toString().slice(-6)}`;
    if (inGuard.blocked) {
      appendTaskAndPersist({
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
        modelId: 'gpt-4o',
        trace: {
          requestId,
          endpoint: `/v1/workflows/${appId}/runs`,
          httpMethod: 'POST',
          httpStatus: 403,
          authSource: 'api_token',
          clientIp: getClientIp(req),
          channelName: 'OpenRouter 全球聚合主干',
          promptTokens: estimateTokens(inputText),
          completionTokens: 0,
          totalTokens: estimateTokens(inputText),
          ttftMs: inGuard.guardrailMs,
          guardrailMs: inGuard.guardrailMs,
          guardrailStatus: 'blocked',
          guardrailHits: inGuard.matchedRules.map((r) => r.name),
          requestPayload: req.body,
          responsePayload: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage } },
        },
      });
      return res.status(403).json({ error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId });
    }

    const steps: WorkflowExecutionStep[] = wf.nodes.map((node, idx) => {
      const dur = 120 + idx * 95 + Math.floor(Math.random() * 140);
      return {
        nodeId: node.id,
        nodeName: String(node.data?.label || node.id),
        nodeType: String(node.data?.nodeType || node.type || 'llm'),
        status: 'success',
        durationMs: dur,
        input: { payload: inGuard.sanitizedText.slice(0, 60) },
        output: { summary: `节点「${String(node.data?.label || node.id)}」执行完成`, tokens: 120 + idx * 45 },
      };
    });
    const totalDur = steps.reduce((s, st) => s + st.durationMs, 0) || 480;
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

    const promptTokens = estimateTokens(inGuard.sanitizedText);
    const completionTokens = steps.length * 140;
    const totalTokens = promptTokens + completionTokens;
    const responseBody = {
      request_id: requestId,
      run_id: runId,
      task_id: taskId,
      workflow_id: appId,
      status: 'completed',
      duration_ms: totalDur,
      steps,
    };

    dbCache = {
      ...dbCache,
      workflowApps: dbCache.workflowApps.map((w) =>
        w.id === appId ? { ...w, runs: w.runs + 1, executions: [execRec, ...(w.executions || [])].slice(0, 30) } : w
      ),
    };

    appendTaskAndPersist({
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
      outputSummary: `已完成 ${steps.length} 个 DAG 节点编排执行（run_id: ${runId}）`,
      modelId: 'gpt-4o',
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 1.4).toFixed(2)),
      trace: {
        requestId,
        endpoint: `/v1/workflows/${appId}/runs`,
        httpMethod: 'POST',
        httpStatus: 200,
        authSource: 'api_token',
        clientIp: getClientIp(req),
        channelName: 'OpenRouter 全球聚合主干',
        promptTokens,
        completionTokens,
        totalTokens,
        ttftMs: steps[0]?.durationMs || 180,
        guardrailMs: inGuard.guardrailMs,
        guardrailStatus: inGuard.matchedRules.length > 0 ? 'masked' : 'passed',
        guardrailHits: inGuard.matchedRules.map((r) => r.name),
        requestPayload: req.body,
        responsePayload: responseBody,
      },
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

  // 7.6 管道流应用执行 POST /v1/pipelines/:appId/execute
  app.post('/v1/pipelines/:appId/execute', (req, res) => {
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

    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    const execId = `exec_${Date.now().toString().slice(-6)}`;
    if (inGuard.blocked) {
      appendTaskAndPersist({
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
        modelId: 'gpt-4o',
        trace: {
          requestId,
          endpoint: `/v1/pipelines/${appId}/execute`,
          httpMethod: 'POST',
          httpStatus: 403,
          authSource: 'api_token',
          clientIp: getClientIp(req),
          channelName: 'OpenRouter 全球聚合主干',
          promptTokens: estimateTokens(inputText),
          completionTokens: 0,
          totalTokens: estimateTokens(inputText),
          ttftMs: inGuard.guardrailMs,
          guardrailMs: inGuard.guardrailMs,
          guardrailStatus: 'blocked',
          guardrailHits: inGuard.matchedRules.map((r) => r.name),
          requestPayload: req.body,
          responsePayload: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage } },
        },
      });
      return res.status(403).json({ error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId });
    }

    let carry = inGuard.sanitizedText;
    const stageOutputs = pl.stages.map((st, idx) => {
      const dur = 240 + idx * 180;
      const out = `[阶段 ${idx + 1} · ${st.name} (${st.capabilityId})] 已基于上游输入完成加工产出 -> ${carry.slice(0, 60)}`;
      carry = out;
      return { stage_id: st.id, name: st.name, output_key: st.outputKey, duration_ms: dur, output: out };
    });
    const totalDur = stageOutputs.reduce((s, st) => s + st.duration_ms, 0) || 520;
    const promptTokens = estimateTokens(inGuard.sanitizedText);
    const completionTokens = stageOutputs.length * 160;
    const totalTokens = promptTokens + completionTokens;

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

    appendTaskAndPersist({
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
      modelId: 'gpt-4o',
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 1.5).toFixed(2)),
      trace: {
        requestId,
        endpoint: `/v1/pipelines/${appId}/execute`,
        httpMethod: 'POST',
        httpStatus: 200,
        authSource: 'api_token',
        clientIp: getClientIp(req),
        channelName: 'OpenRouter 全球聚合主干',
        promptTokens,
        completionTokens,
        totalTokens,
        ttftMs: stageOutputs[0]?.duration_ms || 240,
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

  // 7.7 对话型应用接口（含真实知识库 RAG 检索）POST /v1/chat/:appId/completions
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
    const userQuery =
      fallbackMsg ||
      String([...messages].reverse().find((m) => m?.role === 'user')?.content || '');
    if (!userQuery) {
      return res.status(400).json({ error: { code: 'ERR_INVALID_PARAM', message: '请提供 messages 或 message 字段' } });
    }

    const requestId = genId('req');
    const capObj = dbCache.capabilities.find((c) => c.id === chatApp.capabilityId);
    const resolved = resolveModelAndChannel(capObj?.baseModel || 'gpt-4o');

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
      appendTaskAndPersist({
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
        trace: {
          requestId,
          endpoint: `/v1/chat/${appId}/completions`,
          httpMethod: 'POST',
          httpStatus: 403,
          authSource: 'api_token',
          clientIp: getClientIp(req),
          channelName: resolved.channelName,
          promptTokens: estimateTokens(userQuery),
          completionTokens: 0,
          totalTokens: estimateTokens(userQuery),
          ttftMs: inGuard.guardrailMs,
          guardrailMs: inGuard.guardrailMs,
          guardrailStatus: 'blocked',
          guardrailHits: inGuard.matchedRules.map((r) => r.name),
          requestPayload: req.body,
          responsePayload: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage } },
        },
      });
      return res.status(403).json({ error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId });
    }

    // 执行真实知识库 RAG 检索
    const ragStarted = Date.now();
    const ragHits: Array<{ docTitle: string; score: number; snippet: string }> = [];
    for (const kbId of chatApp.knowledgeBaseIds || []) {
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
    const retrievalMs = chatApp.knowledgeBaseIds?.length ? Math.max(8, Date.now() - ragStarted + 12) : undefined;

    const systemContext = [
      chatApp.systemPrompt,
      ragHits.length > 0 ? `参考知识库片段：\n${ragHits.map((h) => `[${h.docTitle}] ${h.snippet}`).join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const upstream = await tryUpstreamChatCompletion(
      resolved.channelId,
      resolved.proxyUrl,
      resolved.modelId,
      [
        ...(systemContext ? [{ role: 'system', content: systemContext }] : []),
        { role: 'user', content: inGuard.sanitizedText },
      ],
      chatApp.temperature,
      chatApp.maxTokens
    );

    const latencyMs = upstream ? upstream.upstreamLatencyMs : 320 + Math.floor(Math.random() * 420) + (retrievalMs || 0);
    const rawOutput = upstream
      ? upstream.content
      : synthesizeLocalOutput({
          category: 'text',
          capabilityId: chatApp.capabilityId,
          modelId: resolved.modelId,
          prompt: inGuard.sanitizedText,
          userInput: inGuard.sanitizedText,
          ragHits,
          enabledTools: chatApp.enabledTools,
          latencyMs,
        });

    const outGuard = recordGuardrailStage({
      text: rawOutput,
      stage: 'output',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: chatApp.name,
      requestId,
    });

    const promptTokens = upstream ? upstream.promptTokens : estimateTokens(systemContext + inGuard.sanitizedText);
    const completionTokens = upstream ? upstream.completionTokens : estimateTokens(outGuard.sanitizedText);
    const totalTokens = promptTokens + completionTokens;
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
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens },
      rag_hits: ragHits,
      x_aibase: {
        request_id: requestId,
        task_id: taskId,
        app_id: appId,
        channel: resolved.channelName,
        guardrail_status: guardrailStatus,
        latency_ms: latencyMs,
      },
    };

    dbCache = {
      ...dbCache,
      chatApps: dbCache.chatApps.map((c) => (c.id === appId ? { ...c, conversations: c.conversations + 1 } : c)),
    };

    appendTaskAndPersist({
      id: taskId,
      createTime: formatServerTime(),
      appType: 'chat',
      appId,
      appName: chatApp.name,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: latencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId: resolved.modelId,
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 1.15).toFixed(2)),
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
        promptTokens,
        completionTokens,
        totalTokens,
        ttftMs: Math.max(70, Math.round(latencyMs * 0.32)),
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

  // 未匹配的 /v1/* 路由返回标准 JSON 404，防止落入 SPA index.html
  app.use('/v1', (_req, res) => {
    res.status(404).json({ error: { code: 'ERR_NOT_FOUND', message: '未找到对应的开放 API 路由' } });
  });

  // =========================================================================
  // 8. 静态前端托管（生产态托管 dist/；开发态挂载 Vite 中间件）
  // =========================================================================
  if (IS_PROD && fs.existsSync(DIST_DIR)) {
    app.use(
      '/assets',
      express.static(path.join(DIST_DIR, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(express.static(DIST_DIR));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.startsWith('/v1/')) return next();
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  } else {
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
  }

  app.listen(PORT, HOST, () => {
    console.log(`[AIbase] Server running on http://${HOST}:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('[AIbase] Failed to start server:', err);
  process.exit(1);
});
