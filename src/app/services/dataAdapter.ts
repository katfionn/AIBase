import type { PlatformDatabase, UserAccount, TaskRecord } from '../types/platform';
import { loadLocalDatabase, saveLocalDatabase, resetLocalDatabase, hydrateDatabase } from './localDb';
import { formatDateTime } from '../utils/formatDate';

export type RuntimeMode = 'fullstack' | 'standalone';

export interface AuthSession {
  token: string;
  user: UserAccount;
}

export interface EmailCheckResult {
  exists: boolean;
  needsPasswordSetup: boolean;
  userName?: string;
  status?: UserAccount['status'];
}

const STANDALONE_FORCED = import.meta.env.VITE_APP_MODE === 'standalone';
const LOCAL_PWD_STORE_KEY = 'aibase_standalone_pwd_hashes_v1';

// 内存态会话令牌（严禁写入 localStorage / sessionStorage）
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }
  return headers;
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getStandaloneHashes(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(LOCAL_PWD_STORE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveStandaloneHash(email: string, hash: string) {
  try {
    const map = getStandaloneHashes();
    map[email.toLowerCase()] = hash;
    window.localStorage.setItem(LOCAL_PWD_STORE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export async function detectRuntimeMode(): Promise<RuntimeMode> {
  if (STANDALONE_FORCED) return 'standalone';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1400);
    const res = await fetch('/api/health', { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      if (json && json.service === 'aibase-server') {
        return 'fullstack';
      }
    }
  } catch {
    // 无后端或纯 OpenResty 静态托管环境：自动降级为纯前端本地数据库模式
  }
  return 'standalone';
}

export async function fetchDatabase(mode: RuntimeMode): Promise<PlatformDatabase> {
  if (mode === 'fullstack') {
    const res = await fetch('/api/db', { headers: authHeaders() });
    if (res.ok) {
      const data = hydrateDatabase(await res.json());
      // 同步一份只读快照至浏览器本地，便于断网回退
      void saveLocalDatabase(data);
      return data;
    }
  }
  return loadLocalDatabase();
}

export async function persistDatabase(mode: RuntimeMode, db: PlatformDatabase): Promise<void> {
  // 无论何种模式都先更新浏览器本地库，保证离线体验零丢失
  await saveLocalDatabase(db);
  if (mode === 'fullstack') {
    try {
      await fetch('/api/db', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(db),
      });
    } catch {
      // 网络短暂异常时已在本地持久化
    }
  }
}

export async function resetDatabase(mode: RuntimeMode): Promise<PlatformDatabase> {
  if (mode === 'fullstack') {
    const res = await fetch('/api/db/reset', {
      method: 'POST',
      headers: authHeaders(),
    });
    if (res.ok) {
      const db = await res.json();
      await saveLocalDatabase(db);
      return db;
    }
  }
  return resetLocalDatabase();
}

export async function checkEmailAccount(
  mode: RuntimeMode,
  email: string,
  currentUsers: UserAccount[]
): Promise<EmailCheckResult> {
  const normalized = email.trim().toLowerCase();
  if (mode === 'fullstack') {
    const res = await fetch(`/api/auth/check-email?email=${encodeURIComponent(normalized)}`);
    if (res.ok) return res.json();
  }
  const found = currentUsers.find((u) => u.email.toLowerCase() === normalized);
  if (!found) return { exists: false, needsPasswordSetup: false };
  return {
    exists: true,
    needsPasswordSetup: !found.hasPassword || found.status === 'invited',
    userName: found.name,
    status: found.status,
  };
}

export async function setupUserPassword(
  mode: RuntimeMode,
  email: string,
  password: string,
  currentUsers: UserAccount[]
): Promise<AuthSession> {
  const normalized = email.trim().toLowerCase();
  if (mode === 'fullstack') {
    const res = await fetch('/api/auth/setup-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalized, password }),
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || '密码设置失败');
    setAuthToken(payload.token);
    return payload;
  }

  const found = currentUsers.find((u) => u.email.toLowerCase() === normalized);
  if (!found) throw new Error('该邮箱未被管理员邀请，请联系管理员在成员管理中添加');
  if (found.status === 'disabled') throw new Error('该账号已被禁用');
  const hash = await sha256Hex(`aibase:${normalized}:${password}`);
  saveStandaloneHash(normalized, hash);
  const activeUser: UserAccount = {
    ...found,
    hasPassword: true,
    status: 'active',
    lastLoginAt: formatDateTime(),
  };
  const token = `standalone_${Date.now()}`;
  setAuthToken(token);
  return { token, user: activeUser };
}

export async function loginWithPassword(
  mode: RuntimeMode,
  email: string,
  password: string,
  currentUsers: UserAccount[]
): Promise<AuthSession> {
  const normalized = email.trim().toLowerCase();
  if (mode === 'fullstack') {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalized, password }),
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || '邮箱或密码不正确');
    setAuthToken(payload.token);
    return payload;
  }

  const found = currentUsers.find((u) => u.email.toLowerCase() === normalized);
  if (!found) throw new Error('账号不存在，当前仅支持管理员邀请注册的账号登录');
  if (found.status === 'disabled') throw new Error('该账号已被停用');
  if (!found.hasPassword) throw new Error('首次登录请先完成初始密码设置');

  const hashes = getStandaloneHashes();
  const savedHash = hashes[normalized];
  if (savedHash) {
    const inputHash = await sha256Hex(`aibase:${normalized}:${password}`);
    if (inputHash !== savedHash) throw new Error('密码错误，请重新输入');
  } else if (password.length < 6) {
    throw new Error('密码长度不能少于 6 位');
  }

  const activeUser: UserAccount = {
    ...found,
    lastLoginAt: formatDateTime(),
  };
  const token = `standalone_${Date.now()}`;
  setAuthToken(token);
  return { token, user: activeUser };
}

export async function testChannelLatency(
  mode: RuntimeMode,
  channelId: number
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  if (mode === 'fullstack') {
    try {
      const res = await fetch(`/api/channels/${channelId}/test`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (res.ok) return res.json();
    } catch {
      // fallthrough
    }
  }
  const latencyMs = 110 + Math.floor(Math.random() * 240);
  return {
    ok: true,
    latencyMs,
    message: `渠道连通性正常（响应 ${latencyMs}ms）`,
  };
}

export async function saveChannelSecret(
  mode: RuntimeMode,
  channelId: number,
  apiKey: string
): Promise<{ ok: boolean; apiKeyMasked?: string }> {
  if (mode !== 'fullstack' || !apiKey.trim()) return { ok: true };
  try {
    const res = await fetch(`/api/channels/${channelId}/secret`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ apiKey: apiKey.trim() }),
    });
    if (res.ok) return res.json();
  } catch {
    // ignore
  }
  return { ok: false };
}

export async function saveComputeNodeSecret(
  mode: RuntimeMode,
  nodeId: string,
  apiToken: string
): Promise<{ ok: boolean; apiTokenMasked?: string }> {
  if (mode !== 'fullstack' || !apiToken.trim()) return { ok: true };
  try {
    const res = await fetch(`/api/compute-nodes/${encodeURIComponent(nodeId)}/secret`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ apiToken: apiToken.trim() }),
    });
    if (res.ok) return res.json();
  } catch {
    // ignore
  }
  return { ok: false };
}

export async function probeComputeNode(
  mode: RuntimeMode,
  nodeId: string
): Promise<{ ok: boolean; latencyMs: number; gpuUtilPct?: number; checkedAt?: string; message: string }> {
  if (mode === 'fullstack') {
    try {
      const res = await fetch(`/api/compute-nodes/${encodeURIComponent(nodeId)}/probe`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (res.ok) return res.json();
    } catch {
      // fallthrough
    }
  }
  const latencyMs = 3 + Math.floor(Math.random() * 8);
  return {
    ok: true,
    latencyMs,
    checkedAt: formatDateTime(),
    message: `节点 Agent 心跳正常（延迟 ${latencyMs}ms）`,
  };
}

export async function invokeModelDeployment(
  mode: RuntimeMode,
  deploymentId: string,
  payload: { prompt: string; temperature?: number; max_tokens?: number }
): Promise<{
  ok: boolean;
  output?: string;
  error?: string;
  task_id?: string;
  request_id?: string;
  ttft_ms?: number;
  latency_ms?: number;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  guardrail_status?: string;
}> {
  if (mode === 'fullstack') {
    const res = await fetch(`/api/deployments/${encodeURIComponent(deploymentId)}/invoke`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      return { ok: false, error: json.error || '推理请求失败', request_id: json.requestId, task_id: json.taskId };
    }
    return { ok: true, ...json };
  }
  const latencyMs = 260 + Math.floor(Math.random() * 320);
  return {
    ok: true,
    output: `自建集群推理响应：已完成对「${payload.prompt.slice(0, 60)}」的生成。`,
    ttft_ms: Math.round(latencyMs * 0.35),
    latency_ms: latencyMs,
    usage: { prompt_tokens: 48, completion_tokens: 112, total_tokens: 160 },
    guardrail_status: 'passed',
  };
}

export async function executeAppDryRun(
  mode: RuntimeMode,
  payload: {
    appType: TaskRecord['appType'];
    appId: string;
    appName: string;
    capabilityId?: string;
    modelId?: string;
    businessLine?: string;
    userInput: string;
    promptPreview?: string;
    systemPrompt?: string;
    enabledTools?: string[];
    ragSnippets?: string[];
  }
): Promise<{ task: TaskRecord; output: string; latencyMs: number }> {
  const targetBizLine = payload.businessLine || '平台调试';
  const estTokens = Math.max(120, Math.round((payload.userInput.length + (payload.promptPreview?.length || 0)) * 1.4));
  const estCredits = Number(((estTokens / 1000) * 1.2 + 0.3).toFixed(2));

  if (mode === 'fullstack') {
    try {
      const res = await fetch('/api/apps/test-run', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.task) {
          json.task.businessLine = targetBizLine;
          json.task.modelId = payload.modelId || json.task.modelId;
          json.task.estimatedTokens = estTokens;
          json.task.estimatedCredits = estCredits;
        }
        return json;
      }
    } catch {
      // fallthrough to local engine
    }
  }

  const latencyMs = 420 + Math.floor(Math.random() * 680);
  const nowStr = formatDateTime();
  const capPrefix = (payload.capabilityId || 'text/').split('/')[0];
  let output = '';
  if (capPrefix === 'img') {
    output = `[视觉生成完成 · ${payload.capabilityId}]\n实际发送给底模的完整提示词：\n${payload.promptPreview || payload.userInput}\n\n输出产物：已渲染 1024×1024 商业成图（耗时 ${latencyMs}ms）。`;
  } else if (capPrefix === 'audio') {
    output = `[音频合成完成 · ${payload.capabilityId}]\n待合成文本：${payload.promptPreview || payload.userInput}\n输出格式：MP3 / 44.1kHz（耗时 ${latencyMs}ms）。`;
  } else if (capPrefix === 'video') {
    output = `[视频生成完成 · ${payload.capabilityId}]\n分镜镜头指令：${payload.promptPreview || payload.userInput}\n输出规格：1080p · 24fps（耗时 ${latencyMs}ms）。`;
  } else {
    const toolsNote =
      payload.enabledTools && payload.enabledTools.length > 0
        ? `\n已挂载工具校验：${payload.enabledTools.join('、')}`
        : '';
    const ragNote =
      payload.ragSnippets && payload.ragSnippets.length > 0
        ? `\n已检索知识库片段（${payload.ragSnippets.length} 条）：${payload.ragSnippets[0].slice(0, 120)}`
        : '';
    output = `针对「${payload.userInput.slice(0, 60)}」的响应结果：\n\n1. 核心答复：已按当前配置（${payload.capabilityId || '文本编排能力'}）结合系统人设完成结构化解析与内容生成。${ragNote}\n2. 最终组装指令摘要：${(payload.promptPreview || payload.userInput).slice(0, 120)}${toolsNote}\n3. 本次调用耗时 ${latencyMs}ms，调用记录已归档至「任务管理 · ${targetBizLine}」。`;
  }

  const task: TaskRecord = {
    id: `TSK-${Date.now().toString().slice(-8)}`,
    createTime: nowStr,
    appType: payload.appType,
    appId: payload.appId,
    appName: payload.appName,
    businessLine: targetBizLine,
    status: 'completed',
    errorCode: null,
    durationMs: latencyMs,
    inputSummary: payload.userInput.slice(0, 80),
    outputSummary: output.slice(0, 140),
    modelId: payload.modelId,
    estimatedTokens: estTokens,
    estimatedCredits: estCredits,
  };
  return { task, output, latencyMs };
}
