import type {
  ModelDeployment,
  ModelEvaluationJob,
  ModelProviderChannel,
  PlatformDatabase,
  TaskRecord,
  UserAccount,
} from '../types/platform';
import { loadLocalDatabase, saveLocalDatabase, resetLocalDatabase } from './localDb';
import { hydrateProductionDatabase } from '../data/productionBootstrap';
import { formatDateTime } from '../utils/formatDate';
import { simulateDemoDeployment } from './demoLocalApiEngine';
import {
  fetchDemoChannelModelsRealFirst,
  getDemoChannelSecret,
  invokeDemoUpstreamRealFirst,
  saveDemoChannelSecret,
} from './demoUpstreamClient';
import type { DiscoveredRemoteModelMetadata } from '../utils/modelConfigRegistry';
import { resolveEffectiveRuntimeGovernance } from '../utils/modelGovernance';

export class ProductionInvokeError extends Error {
  taskId?: string;
  errorCode?: string;
  task?: TaskRecord;

  constructor(message: string, opts?: { taskId?: string; errorCode?: string; task?: TaskRecord }) {
    super(message);
    this.name = 'ProductionInvokeError';
    this.taskId = opts?.taskId;
    this.errorCode = opts?.errorCode;
    this.task = opts?.task;
  }
}

export type RuntimeMode = 'production' | 'demo';

export interface RuntimeEnvironment {
  mode: RuntimeMode;
  hasDemoBundle: boolean;
  needsAdminClaim: boolean;
}

export interface BootstrapStatus {
  needsAdminClaim: boolean;
  hasEnvPasscode: boolean;
  defaultAdminEmail: string;
}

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

const DEMO_FORCED = import.meta.env.VITE_APP_MODE === 'demo' || import.meta.env.VITE_APP_MODE === 'standalone';
const LOCAL_PWD_STORE_KEY = 'aibase_demo_pwd_hashes_v1';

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

function getDemoHashes(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(LOCAL_PWD_STORE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveDemoHash(email: string, hash: string) {
  try {
    const map = getDemoHashes();
    map[email.toLowerCase()] = hash;
    window.localStorage.setItem(LOCAL_PWD_STORE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

/**
 * 严格区分生产环境与独立 Demo 形态：
 * - Demo 构建产物（VITE_APP_MODE=demo）零网络探测、零后端依赖，直接返回 demo；
 * - 生产构建产物向 /api/health 探测生产服务端状态。
 */
export async function detectRuntimeEnvironment(): Promise<RuntimeEnvironment> {
  if (DEMO_FORCED) {
    return { mode: 'demo', hasDemoBundle: false, needsAdminClaim: false };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch('/api/health', { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      if (json && json.service === 'aibase-server') {
        return {
          mode: 'production',
          hasDemoBundle: Boolean(json.hasDemoBundle),
          needsAdminClaim: Boolean(json.needsAdminClaim),
        };
      }
    }
  } catch {
    // 无生产后端响应时回退为本地演示模式
  }
  return { mode: 'demo', hasDemoBundle: false, needsAdminClaim: false };
}

export async function fetchBootstrapStatus(mode: RuntimeMode): Promise<BootstrapStatus> {
  if (mode !== 'production') {
    return { needsAdminClaim: false, hasEnvPasscode: false, defaultAdminEmail: 'admin@aibase.internal' };
  }
  const res = await fetch('/api/auth/bootstrap-status');
  if (!res.ok) {
    throw new Error('无法获取服务端初始化状态');
  }
  return res.json();
}

export async function claimInitialAdmin(
  email: string,
  name: string,
  password: string
): Promise<AuthSession> {
  const res = await fetch('/api/auth/claim-admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: email.replace(/\s+/g, '').toLowerCase(),
      name: name.trim(),
      password,
    }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.error || '管理员初始化失败');
  }
  setAuthToken(payload.token);
  return payload;
}

export async function fetchDatabase(mode: RuntimeMode): Promise<PlatformDatabase> {
  if (mode === 'production') {
    const res = await fetch('/api/db', { headers: authHeaders() });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `拉取生产数据失败 (HTTP ${res.status})`);
    }
    return hydrateProductionDatabase(await res.json());
  }
  return loadLocalDatabase();
}

export async function persistDatabase(mode: RuntimeMode, db: PlatformDatabase): Promise<void> {
  if (mode === 'production') {
    if (!inMemoryToken) return;
    const res = await fetch('/api/db', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(db),
    });
    if (!res.ok) {
      console.error('生产库保存失败', res.status);
    }
    return;
  }
  await saveLocalDatabase(db);
}

export async function resetDatabase(mode: RuntimeMode): Promise<PlatformDatabase> {
  if (mode === 'production') {
    const res = await fetch('/api/db/reset', {
      method: 'POST',
      headers: authHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || '重置生产配置失败');
    }
    return hydrateProductionDatabase(await res.json());
  }
  return resetLocalDatabase();
}

export async function logoutSession(mode: RuntimeMode): Promise<void> {
  if (mode === 'production' && inMemoryToken) {
    try {
      await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders() });
    } catch {
      // ignore
    }
  }
  setAuthToken(null);
}

export async function checkEmailAccount(
  mode: RuntimeMode,
  email: string,
  currentUsers: UserAccount[]
): Promise<EmailCheckResult> {
  const normalized = email.trim().toLowerCase();
  if (mode === 'production') {
    const res = await fetch(`/api/auth/check-email?email=${encodeURIComponent(normalized)}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || '账号校验失败');
    }
    return res.json();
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
  if (mode === 'production') {
    const res = await fetch('/api/auth/setup-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalized, password }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || '密码设置失败');
    setAuthToken(payload.token);
    return payload;
  }

  const found = currentUsers.find((u) => u.email.toLowerCase() === normalized);
  if (!found) throw new Error('该邮箱未被管理员邀请，请联系管理员在成员管理中添加');
  if (found.status === 'disabled') throw new Error('该账号已被禁用');
  const hash = await sha256Hex(`aibase:${normalized}:${password}`);
  saveDemoHash(normalized, hash);
  const activeUser: UserAccount = {
    ...found,
    hasPassword: true,
    status: 'active',
    lastLoginAt: formatDateTime(),
  };
  const token = `demo_${Date.now()}`;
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
  if (mode === 'production') {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalized, password }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || '邮箱或密码不正确');
    setAuthToken(payload.token);
    return payload;
  }

  const found = currentUsers.find((u) => u.email.toLowerCase() === normalized);
  if (!found) throw new Error('账号不存在，当前仅支持管理员邀请注册的账号登录');
  if (found.status === 'disabled') throw new Error('该账号已被停用');
  if (!found.hasPassword) throw new Error('首次登录请先完成初始密码设置');

  const hashes = getDemoHashes();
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
  const token = `demo_${Date.now()}`;
  setAuthToken(token);
  return { token, user: activeUser };
}

export async function updateUserProfileApi(
  mode: RuntimeMode,
  user: UserAccount,
  patch: { name: string; avatarUrl?: string }
): Promise<UserAccount> {
  const cleanName = patch.name.trim();
  if (!cleanName || cleanName.length > 32) {
    throw new Error('昵称长度需在 1~32 个字符之间');
  }
  if (mode === 'production') {
    const res = await fetch('/api/auth/profile', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ name: cleanName, avatarUrl: patch.avatarUrl }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || '个人资料保存失败');
    return payload.user as UserAccount;
  }
  return {
    ...user,
    name: cleanName,
    avatarUrl: patch.avatarUrl || undefined,
  };
}

export async function changeUserPasswordApi(
  mode: RuntimeMode,
  user: UserAccount,
  oldPassword: string,
  newPassword: string
): Promise<void> {
  if (!oldPassword || !newPassword) {
    throw new Error('请输入当前密码与新密码');
  }
  if (newPassword.length < 8) {
    throw new Error('新密码长度至少需要 8 位字符');
  }
  if (mode === 'production') {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ oldPassword, newPassword }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || '密码修改失败');
    return;
  }

  const normalized = user.email.trim().toLowerCase();
  const hashes = getDemoHashes();
  const savedHash = hashes[normalized];
  if (savedHash) {
    const inputHash = await sha256Hex(`aibase:${normalized}:${oldPassword}`);
    if (inputHash !== savedHash) throw new Error('当前密码不正确，请核对后重试');
  } else if (oldPassword.length < 6) {
    throw new Error('当前密码验证失败');
  }
  const nextHash = await sha256Hex(`aibase:${normalized}:${newPassword}`);
  saveDemoHash(normalized, nextHash);
}

export async function testChannelLatency(
  mode: RuntimeMode,
  channelId: number,
  channelSnapshot?: ModelProviderChannel
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  if (mode === 'production') {
    const res = await fetch(`/api/channels/${channelId}/test`, {
      method: 'POST',
      headers: authHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        latencyMs: Number(json.latencyMs) || 0,
        message: json.message || json.error || `渠道探测失败 (HTTP ${res.status})`,
      };
    }
    return json;
  }

  // Demo 模式：若用户已填入真实密钥且渠道地址有效，优先直连上游 /models 探测
  const demoKey = getDemoChannelSecret(channelId);
  const proxyUrl = channelSnapshot?.proxyUrl?.trim().replace(/\/+$/, '');
  if (demoKey && proxyUrl && /^https?:\/\//i.test(proxyUrl)) {
    const started = performance.now();
    try {
      const res = await fetch(`${proxyUrl}/models`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${demoKey}` },
        signal: AbortSignal.timeout(8000),
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      if (res.ok) {
        return {
          ok: true,
          latencyMs,
          message: `Demo 直连上游成功（HTTP ${res.status} · ${latencyMs}ms）`,
        };
      }
      return {
        ok: false,
        latencyMs,
        message: `上游接口返回 HTTP ${res.status}，请核对 API Key 与代理地址`,
      };
    } catch (err) {
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      return {
        ok: false,
        latencyMs,
        message: `浏览器直连上游失败（${err instanceof Error ? err.message : 'CORS 或网络受限'}）`,
      };
    }
  }

  const latencyMs = 95 + Math.floor(Math.random() * 140);
  return {
    ok: true,
    latencyMs,
    message: `Demo 未配置真实密钥，已返回演示连通结果（${latencyMs}ms）；填入真实 API Key 后将真实探测上游`,
  };
}

export async function testNotificationChannel(
  mode: RuntimeMode,
  channelId: number
): Promise<{ ok: boolean; message: string }> {
  if (mode === 'production') {
    const res = await fetch(`/api/notifications/${channelId}/test`, {
      method: 'POST',
      headers: authHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && json.ok),
      message: json.message || json.error || (res.ok ? '测试消息推送成功' : `推送失败 (HTTP ${res.status})`),
    };
  }
  return {
    ok: true,
    message: '本地 Demo 模式已模拟发送测试告警消息（生产环境将真实向 Webhook/飞书/钉钉外发）',
  };
}

function maskKeyForUi(raw: string): string {
  const s = raw.trim();
  if (s.length <= 8) return `${s.slice(0, 2)}••••`;
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export async function saveChannelSecret(
  mode: RuntimeMode,
  channelId: number,
  apiKey: string,
  channelSnapshot?: ModelProviderChannel
): Promise<{ ok: boolean; apiKeyMasked?: string; error?: string }> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) return { ok: true };
  if (mode !== 'production') {
    saveDemoChannelSecret(channelId, cleanKey);
    return { ok: true, apiKeyMasked: maskKeyForUi(cleanKey) };
  }
  const res = await fetch(`/api/channels/${channelId}/secret`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      apiKey: cleanKey,
      ...(channelSnapshot ? { channel: channelSnapshot } : {}),
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: json.error || `保存渠道密钥失败 (HTTP ${res.status})` };
  return json;
}

export async function fetchChannelModelMetadata(
  mode: RuntimeMode,
  channel: ModelProviderChannel
): Promise<{
  ok: boolean;
  models: DiscoveredRemoteModelMetadata[];
  source: 'remote_api' | 'catalog_fallback';
  fallbackReason?: string;
  error?: string;
}> {
  if (mode === 'production') {
    const res = await fetch(`/api/channels/${channel.id}/fetch-models`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ channel }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        models: [],
        source: 'remote_api',
        error: json.error || `拉取渠道模型信息失败 (HTTP ${res.status})`,
      };
    }
    return {
      ok: true,
      models: Array.isArray(json.models) ? json.models : [],
      source: 'remote_api',
    };
  }
  return fetchDemoChannelModelsRealFirst(channel);
}

export async function saveComputeNodeSecret(
  mode: RuntimeMode,
  nodeId: string,
  apiToken: string
): Promise<{ ok: boolean; apiTokenMasked?: string }> {
  if (mode !== 'production' || !apiToken.trim()) return { ok: true };
  const res = await fetch(`/api/compute-nodes/${encodeURIComponent(nodeId)}/secret`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ apiToken: apiToken.trim() }),
  });
  if (!res.ok) return { ok: false };
  return res.json();
}

export async function saveComputeNodeCredentials(
  mode: RuntimeMode,
  nodeId: string,
  payload: {
    sshAuthType: 'private_key' | 'password';
    sshPrivateKey?: string;
    sshPassword?: string;
    sshPassphrase?: string;
  }
): Promise<{ ok: boolean; sshCredentialMasked?: string; error?: string }> {
  if (mode !== 'production') {
    return {
      ok: true,
      sshCredentialMasked:
        payload.sshAuthType === 'private_key' ? 'SHA256:••••demo (私钥)' : '密码凭证 ••••',
    };
  }
  const res = await fetch(`/api/compute-nodes/${encodeURIComponent(nodeId)}/credentials`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: json.error || '保存 SSH 凭证失败' };
  return json;
}

export async function inspectComputeNode(
  mode: RuntimeMode,
  nodeId: string
): Promise<{
  ok: boolean;
  mode?: 'real_ssh' | 'agent_heartbeat' | 'demo_sandbox';
  latencyMs: number;
  message: string;
  rawOutput?: string;
}> {
  if (mode === 'production') {
    const res = await fetch(`/api/compute-nodes/${encodeURIComponent(nodeId)}/inspect`, {
      method: 'POST',
      headers: authHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && json.ok),
      mode: json.mode,
      latencyMs: Number(json.latencyMs) || 0,
      message: json.message || json.error || `体检请求失败 (HTTP ${res.status})`,
      rawOutput: json.rawOutput,
    };
  }
  return {
    ok: true,
    mode: 'demo_sandbox',
    latencyMs: 6,
    message: 'Demo 沙箱模式体检通过（生产部署版本将通过 SSH 真实采集 nvidia-smi 与 Docker 环境）',
  };
}

export async function bootstrapComputeNode(
  mode: RuntimeMode,
  nodeId: string,
  executeRemote: boolean
): Promise<{
  ok: boolean;
  executed?: boolean;
  script: string;
  stdout?: string;
  stderr?: string;
  message: string;
}> {
  if (mode === 'production') {
    const res = await fetch(`/api/compute-nodes/${encodeURIComponent(nodeId)}/bootstrap`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ executeRemote }),
    });
    const json = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && json.ok),
      executed: Boolean(json.executed),
      script: json.script || '',
      stdout: json.stdout,
      stderr: json.stderr,
      message: json.message || json.error || '初始化请求完成',
    };
  }
  return {
    ok: true,
    executed: false,
    script: '#!/usr/bin/env bash\nsudo mkdir -p /data/models && nvidia-smi',
    message: 'Demo 模式下已生成标准 Linux GPU 初始化脚本',
  };
}

export async function fetchNodeAgentScript(
  mode: RuntimeMode,
  nodeId: string
): Promise<{ ok: boolean; oneLiner: string; script: string; tokenMasked?: string }> {
  if (mode === 'production') {
    const res = await fetch(`/api/compute-nodes/${encodeURIComponent(nodeId)}/agent-script?format=json`, {
      headers: authHeaders(),
    });
    if (res.ok) return res.json();
    const err = await res.json().catch(() => ({}));
    return {
      ok: false,
      oneLiner: '',
      script: `# 获取 Agent 脚本失败：${err.error || `HTTP ${res.status}`}`,
    };
  }
  return {
    ok: true,
    oneLiner: `# Demo 离线演示模式无中心服务端；部署生产版本后可生成带签名 Token 的 Linux Agent 安装命令`,
    script: '# Demo 离线模式仅展示示例节点状态，连接真实 GPU 机器请使用生产全栈部署版本',
  };
}

export async function deployModelToLinuxNode(
  mode: RuntimeMode,
  deploymentId: string,
  payload: {
    deployment: Record<string, unknown>;
    hfToken?: string;
    serviceApiKey?: string;
  }
): Promise<{ ok: boolean; deployment?: ModelDeployment; error?: string }> {
  if (mode === 'production') {
    const res = await fetch(`/api/deployments/${encodeURIComponent(deploymentId)}/deploy`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && json.ok),
      deployment: json.deployment,
      error: json.error || (!res.ok ? `部署失败 (HTTP ${res.status})` : undefined),
    };
  }
  return simulateDemoDeployment({
    deployment: payload.deployment as unknown as ModelDeployment,
    workerNodes: [],
    existingDeployments: [],
  });
}

export async function runDeploymentAction(
  mode: RuntimeMode,
  deploymentId: string,
  action: 'start' | 'stop' | 'restart' | 'health' | 'logs' | 'undeploy'
): Promise<{
  ok: boolean;
  action: string;
  message: string;
  status?: ModelDeployment['status'];
  logs?: string[];
  latencyMs?: number;
}> {
  if (mode === 'production') {
    const res = await fetch(`/api/deployments/${encodeURIComponent(deploymentId)}/action`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action }),
    });
    const json = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && json.ok),
      action,
      message: json.message || json.error || `操作失败 (HTTP ${res.status})`,
      status: json.status,
      logs: json.logs,
      latencyMs: json.latencyMs,
    };
  }
  return { ok: true, action, message: `Demo 沙箱已完成操作：${action}` };
}

export async function probeComputeNode(
  mode: RuntimeMode,
  nodeId: string
): Promise<{ ok: boolean; latencyMs: number; gpuUtilPct?: number; checkedAt?: string; message: string }> {
  if (mode === 'production') {
    const res = await fetch(`/api/compute-nodes/${encodeURIComponent(nodeId)}/probe`, {
      method: 'POST',
      headers: authHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        latencyMs: 0,
        message: json.message || json.error || `节点探测失败 (HTTP ${res.status})`,
      };
    }
    return json;
  }
  const latencyMs = 3 + Math.floor(Math.random() * 8);
  return {
    ok: true,
    latencyMs,
    checkedAt: formatDateTime(),
    message: `Demo 节点心跳正常（延迟 ${latencyMs}ms）`,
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
  if (mode === 'production') {
    const res = await fetch(`/api/deployments/${encodeURIComponent(deploymentId)}/invoke`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        error: json.error || `推理请求失败 (HTTP ${res.status})`,
        request_id: json.requestId,
        task_id: json.taskId,
      };
    }
    return { ok: true, ...json };
  }
  const latencyMs = 180 + Math.floor(Math.random() * 220);
  return {
    ok: true,
    output: `[Demo 本地模拟推理] 已完成对「${payload.prompt.slice(0, 60)}」的生成。`,
    ttft_ms: Math.round(latencyMs * 0.35),
    latency_ms: latencyMs,
    usage: { prompt_tokens: 48, completion_tokens: 112, total_tokens: 160 },
    guardrail_status: 'passed',
  };
}

export async function runTrainingAction(
  mode: RuntimeMode,
  jobId: string,
  action: 'start' | 'logs' | 'stop'
): Promise<{ ok: boolean; stdout?: string; stderr?: string; message: string }> {
  if (mode === 'production') {
    const res = await fetch(`/api/training/${encodeURIComponent(jobId)}/action`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action }),
    });
    const json = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && json.ok),
      stdout: json.stdout,
      stderr: json.stderr,
      message: json.message || json.error || `训练控制失败 (HTTP ${res.status})`,
    };
  }
  return {
    ok: true,
    message: `Demo 沙箱已执行训练控制：${action}`,
  };
}

export async function runEvaluationJob(
  mode: RuntimeMode,
  evalId: string,
  jobPayload?: ModelEvaluationJob
): Promise<{ ok: boolean; evaluation?: ModelEvaluationJob; error?: string }> {
  if (mode === 'production') {
    const res = await fetch(`/api/evaluations/${encodeURIComponent(evalId)}/run`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(jobPayload ? { job: jobPayload } : {}),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json.error || `评测执行失败 (HTTP ${res.status})` };
    }
    return { ok: true, evaluation: json.evaluation };
  }
  return { ok: true };
}

export async function submitEvaluationHumanReview(
  mode: RuntimeMode,
  evalId: string,
  payload: {
    caseId?: string;
    verdict?: 'pass' | 'fail' | 'needs_fix';
    preferredModelId?: string;
    gsbVerdict?: 'better' | 'same' | 'worse';
    blindVoted?: boolean;
    defectTags?: string[];
    score?: number;
    correctedAnswer?: string;
    note?: string;
    revealBlind?: boolean;
  }
): Promise<{ ok: boolean; evaluation?: ModelEvaluationJob; error?: string }> {
  if (mode === 'production') {
    const res = await fetch(`/api/evaluations/${encodeURIComponent(evalId)}/human-review`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json.error || `提交人工复核失败 (HTTP ${res.status})` };
    }
    return { ok: true, evaluation: json.evaluation };
  }
  return { ok: true };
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
    overrides?: Record<string, unknown>;
    demoDb?: PlatformDatabase;
  }
): Promise<{
  task: TaskRecord;
  output: string;
  mediaUrl?: string;
  latencyMs: number;
  isFallbackMock?: boolean;
  fallbackReason?: string;
  channelName?: string;
}> {
  const targetBizLine = payload.businessLine || '平台调试';
  const estTokens = Math.max(120, Math.round((payload.userInput.length + (payload.promptPreview?.length || 0)) * 1.4));
  const estCredits = Number(((estTokens / 1000) * 1.2 + 0.3).toFixed(2));

  // 生产模式：严禁静默降级为假输出，必须真实调用服务端并透传包含任务 ID 的真实错误
  if (mode === 'production') {
    const { demoDb: _omitDemoDb, ...serverPayload } = payload;
    const res = await fetch('/api/apps/test-run', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(serverPayload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ProductionInvokeError(
        json.error || `上游模型推理失败 (HTTP ${res.status})`,
        {
          taskId: json.task?.id || json.task_id,
          errorCode: json.code || json.task?.errorCode || `HTTP_${res.status}`,
          task: json.task,
        }
      );
    }
    return {
      task: json.task,
      output: json.output || '',
      mediaUrl: json.mediaUrl,
      latencyMs: Number(json.latencyMs) || 0,
      isFallbackMock: false,
      channelName: json.channelName,
    };
  }

  // Demo 纯前端模式：先执行与生产完全一致的模型治理校验，再优先尝试真实渠道请求
  const capPrefixRaw = (payload.capabilityId || 'text/').split('/')[0];
  const capPrefix: 'text' | 'img' | 'audio' | 'video' =
    capPrefixRaw === 'img' || capPrefixRaw === 'audio' || capPrefixRaw === 'video' ? capPrefixRaw : 'text';
  const nowStr = formatDateTime();

  const demoDb = payload.demoDb || (await loadLocalDatabase());
  const capObj = payload.capabilityId
    ? demoDb.capabilities.find((c) => c.id === payload.capabilityId)
    : undefined;
  const targetModelId = payload.modelId || capObj?.baseModel;
  const modelCfg = targetModelId ? demoDb.models.find((m) => m.id === targetModelId) : undefined;

  let enforcedEffectiveParams: Record<string, unknown> | undefined = payload.overrides;
  let modelSnapshot = undefined;

  if (modelCfg) {
    const gov = resolveEffectiveRuntimeGovernance({
      model: modelCfg,
      capability: capObj,
      requestOverrides: payload.overrides,
      requestedFeatures: {
        functionCalling:
          payload.enabledTools && payload.enabledTools.length > 0 ? true : undefined,
      },
      capturedAt: nowStr,
    });
    if (!gov.ok) {
      const failedTask: TaskRecord = {
        id: `TSK-${Date.now().toString().slice(-8)}`,
        createTime: nowStr,
        appType: payload.appType,
        appId: payload.appId,
        appName: payload.appName,
        businessLine: targetBizLine,
        status: 'failed',
        errorCode: gov.errorCode,
        errorMessage: `${gov.message} ${gov.remediationHint}`,
        durationMs: 12,
        inputSummary: payload.userInput.slice(0, 80),
        modelId: targetModelId,
        modelSnapshot: gov.modelSnapshot,
        estimatedTokens: 0,
        estimatedCredits: 0,
      };
      throw new ProductionInvokeError(`${gov.message} ${gov.remediationHint}`, {
        taskId: failedTask.id,
        errorCode: gov.errorCode,
        task: failedTask,
      });
    }
    enforcedEffectiveParams = gov.effectiveParams;
    modelSnapshot = gov.modelSnapshot;
  }

  let fallbackReason: string | undefined;
  let fallbackChannelName: string | undefined;

  if (targetModelId) {
    const upstream = await invokeDemoUpstreamRealFirst({
      db: demoDb,
      modelId: targetModelId,
      capabilityCategory: capPrefix,
      prompt: payload.promptPreview || payload.userInput,
      systemPrompt: payload.systemPrompt,
      overrides: enforcedEffectiveParams,
    });
    if (upstream.ok) {
      const totalTokens =
        (upstream.promptTokens || 0) + (upstream.completionTokens || 0) || estTokens;
      const task: TaskRecord = {
        id: `TSK-${Date.now().toString().slice(-8)}`,
        createTime: nowStr,
        appType: payload.appType,
        appId: payload.appId,
        appName: payload.appName,
        businessLine: targetBizLine,
        status: 'completed',
        errorCode: null,
        durationMs: upstream.latencyMs,
        inputSummary: payload.userInput.slice(0, 80),
        outputSummary: upstream.output.slice(0, 140),
        modelId: targetModelId,
        modelSnapshot,
        estimatedTokens: totalTokens,
        estimatedCredits: Number(((totalTokens / 1000) * 1.2 + 0.3).toFixed(2)),
      };
      return {
        task,
        output: upstream.output,
        mediaUrl: upstream.mediaUrl,
        latencyMs: upstream.latencyMs,
        isFallbackMock: false,
        channelName: upstream.channelName,
      };
    }
    fallbackReason = upstream.errorReason;
    fallbackChannelName = upstream.channelName;
  } else {
    fallbackReason = '当前能力未绑定底模 ID';
  }

  // 仅在 Demo 模式下真实请求不可用/报错时执行模拟降级
  const latencyMs = 280 + Math.floor(Math.random() * 420);
  let output = '';
  if (capPrefix === 'img') {
    output = `[Demo 降级模拟视觉生成 · ${payload.capabilityId}]\n实际组装提示词：\n${payload.promptPreview || payload.userInput}\n\n输出规格：1024×1024 商业成图（耗时 ${latencyMs}ms）。`;
  } else if (capPrefix === 'audio') {
    output = `[Demo 降级模拟音频合成 · ${payload.capabilityId}]\n待合成文本：${payload.promptPreview || payload.userInput}\n输出格式：MP3 / 44.1kHz（耗时 ${latencyMs}ms）。`;
  } else if (capPrefix === 'video') {
    output = `[Demo 降级模拟视频生成 · ${payload.capabilityId}]\n分镜镜头指令：${payload.promptPreview || payload.userInput}\n输出规格：1080p · 24fps（耗时 ${latencyMs}ms）。`;
  } else {
    const toolsNote =
      payload.enabledTools && payload.enabledTools.length > 0
        ? `\n已挂载工具校验：${payload.enabledTools.join('、')}`
        : '';
    const ragNote =
      payload.ragSnippets && payload.ragSnippets.length > 0
        ? `\n已检索知识库片段（${payload.ragSnippets.length} 条）：${payload.ragSnippets[0].slice(0, 120)}`
        : '';
    output = `[Demo 降级模拟响应] 针对「${payload.userInput.slice(0, 60)}」的演示结果：\n\n1. 核心答复：已按当前配置（${payload.capabilityId || '文本编排能力'}）结合系统人设完成结构化解析与内容生成。${ragNote}\n2. 最终组装指令摘要：${(payload.promptPreview || payload.userInput).slice(0, 120)}${toolsNote}\n3. 本次调用耗时 ${latencyMs}ms，记录已归档至「任务管理 · ${targetBizLine}」。`;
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
    modelId: targetModelId,
    modelSnapshot,
    estimatedTokens: estTokens,
    estimatedCredits: estCredits,
  };
  return {
    task,
    output,
    latencyMs,
    isFallbackMock: true,
    fallbackReason,
    channelName: fallbackChannelName,
  };
}

export interface StorageTopologyReportClient {
  schemaVersion: string;
  autoMigrate: boolean;
  lastPersistError?: string | null;
  business: {
    type: string;
    mode: 'local' | 'external';
    endpoint: string;
    health: { ok: boolean; latencyMs: number; version?: string; error?: string };
    tables: Record<string, number>;
  };
  logs: {
    type: string;
    sharedWithBusiness: boolean;
    mode: 'local' | 'external';
    endpoint: string;
    health: { ok: boolean; latencyMs: number; version?: string; error?: string };
    tables: Record<string, number>;
  };
  vector: {
    type: string;
    mode: 'local' | 'external';
    endpoint: string;
    collectionName: string;
    dimension: number;
    vectorCount: number;
    health: { ok: boolean; latencyMs: number; detail?: string; error?: string };
  };
  cache: {
    type: string;
    mode: 'local' | 'external';
    endpoint: string;
    health: { ok: boolean; latencyMs: number; detail?: string; error?: string };
  };
}

export async function fetchStorageTopology(mode: RuntimeMode): Promise<StorageTopologyReportClient | null> {
  if (mode !== 'production') return null;
  const res = await fetch('/api/system/storage', { headers: authHeaders() });
  if (!res.ok) return null;
  return res.json();
}

export async function testExternalStorage(
  mode: RuntimeMode,
  payload: {
    domain: 'business' | 'logs' | 'vector' | 'cache';
    type: string;
    url: string;
    apiKey?: string;
    databaseName?: string;
    collectionName?: string;
    dimension?: number;
    ssl?: boolean;
  }
): Promise<{ ok: boolean; latencyMs: number; detail?: string; error?: string }> {
  if (mode !== 'production') {
    return {
      ok: false,
      latencyMs: 0,
      error: 'Demo 纯前端模式无法从浏览器直连内网数据库，请复制下方配置至生产服务器启动验证',
    };
  }
  const res = await fetch('/api/system/storage/test', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, latencyMs: 0, error: json.error || `HTTP ${res.status}` };
  }
  return json;
}

