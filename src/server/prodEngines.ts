import type {
  ComputeNode,
  ModelDeployment,
  ModelTrainingJob,
  NotificationChannel,
  TaskRecord,
} from '../app/types/platform.ts';
import { shellQuote } from '../app/utils/deploymentPlanner.ts';
import { execSshCommand, isAllowedLinuxHost, type NodeSecretRecord } from './linuxOps.ts';

/**
 * 校验公网 HTTPS/HTTP 外发地址（阻断回环、云元数据与私有网段，防止 SSRF）
 */
export function isSafePublicHttpUrl(rawUrl: string): boolean {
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

/**
 * 校验受信任的推理上游地址：
 * - 普通外部渠道：必须通过公网地址校验；
 * - 管理员已显式注册且运行中的自建 GPU 部署节点：允许访问其登记的 VPC 内网地址（仍严格阻断回环与云元数据）。
 */
export function isAllowedUpstreamEndpoint(rawUrl: string, isRegisteredSelfHosted: boolean): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (isRegisteredSelfHosted) {
      return isAllowedLinuxHost(parsed.hostname).ok;
    }
    return isSafePublicHttpUrl(rawUrl);
  } catch {
    return false;
  }
}

export interface UpstreamCallResult {
  ok: true;
  content: string;
  promptTokens: number;
  completionTokens: number;
  upstreamLatencyMs: number;
}

export interface UpstreamCallFailure {
  ok: false;
  httpStatus: number;
  code: string;
  message: string;
  upstreamLatencyMs: number;
}

/**
 * 生产级真实上游 OpenAI 兼容推理调用（绝不伪造模拟文本）
 */
export async function invokeRealUpstreamChat(params: {
  proxyUrl?: string;
  apiKey?: string;
  modelId: string;
  messages: Array<{ role: string; content: string }>;
  temperature: number;
  maxTokens: number;
  isRegisteredSelfHosted: boolean;
  timeoutMs?: number;
}): Promise<UpstreamCallResult | UpstreamCallFailure> {
  const started = Date.now();
  if (!params.proxyUrl) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'ERR_NO_UPSTREAM_CHANNEL',
      message: `模型「${params.modelId}」未绑定任何可用的供应商渠道或运行中的自建 GPU 部署，请先在「模型管理」配置真实上游服务`,
      upstreamLatencyMs: 0,
    };
  }
  if (!isAllowedUpstreamEndpoint(params.proxyUrl, params.isRegisteredSelfHosted)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'ERR_INVALID_UPSTREAM_URL',
      message: `上游端点地址「${params.proxyUrl}」未通过安全白名单校验`,
      upstreamLatencyMs: 0,
    };
  }
  if (!params.isRegisteredSelfHosted && !params.apiKey) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'ERR_MISSING_CHANNEL_SECRET',
      message: `模型「${params.modelId}」关联渠道尚未配置真实 API Key，请在「模型与渠道 -> 供应商渠道」录入服务端密钥`,
      upstreamLatencyMs: 0,
    };
  }

  const endpoint = `${params.proxyUrl.replace(/\/+$/, '')}/chat/completions`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: params.modelId,
        messages: params.messages,
        temperature: params.temperature,
        max_tokens: params.maxTokens,
      }),
      signal: AbortSignal.timeout(params.timeoutMs || 30000),
    });
    const elapsed = Math.max(1, Date.now() - started);
    const rawText = await res.text();
    let parsed: {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    } | null = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status >= 400 && res.status < 600 ? res.status : 502,
        code: 'ERR_UPSTREAM_ERROR',
        message: parsed?.error?.message || `上游推理服务返回 HTTP ${res.status}：${rawText.slice(0, 240)}`,
        upstreamLatencyMs: elapsed,
      };
    }

    const content = parsed?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'ERR_UPSTREAM_EMPTY',
        message: '上游模型接口返回成功但未包含有效 choices[0].message.content 字段',
        upstreamLatencyMs: elapsed,
      };
    }

    return {
      ok: true,
      content,
      promptTokens: Number(parsed?.usage?.prompt_tokens) || Math.max(16, Math.round(JSON.stringify(params.messages).length * 0.6)),
      completionTokens: Number(parsed?.usage?.completion_tokens) || Math.max(16, Math.round(content.length * 0.8)),
      upstreamLatencyMs: elapsed,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'ERR_UPSTREAM_UNREACHABLE',
      message: `无法连接上游推理服务 ${endpoint}：${err instanceof Error ? err.message : '网络请求超时'}`,
      upstreamLatencyMs: Math.max(1, Date.now() - started),
    };
  }
}

/**
 * 生产级真实通知通道派发（Webhook / 飞书 / 钉钉），严格校验外发 URL
 */
export async function sendRealNotification(
  channel: NotificationChannel,
  payload: {
    eventType: string;
    task?: TaskRecord;
    summary: string;
    timestamp: string;
  }
): Promise<{ ok: boolean; status: 'sent' | 'failed'; httpStatus?: number; message: string }> {
  const renderTemplateJson = (template: string): Record<string, unknown> => {
    const replaced = template
      .split('{{event_type}}').join(payload.eventType)
      .split('{{task_id}}').join(payload.task?.id || 'TEST')
      .split('{{business_line}}').join(payload.task?.businessLine || '系统告警')
      .split('{{error_code}}').join(payload.task?.errorCode || 'TEST_PING')
      .split('{{timestamp}}').join(payload.timestamp)
      .split('{{summary}}').join(payload.summary);
    try {
      return JSON.parse(replaced);
    } catch {
      return { event: payload.eventType, summary: payload.summary, timestamp: payload.timestamp };
    }
  };

  if (channel.type === 'webhook') {
    const url = (channel.config.webhookUrl || '').trim();
    if (!url || !isSafePublicHttpUrl(url)) {
      return { ok: false, status: 'failed', message: 'Webhook 地址未配置或未通过公网安全地址校验' };
    }
    const bodyObj = channel.config.customBody
      ? renderTemplateJson(channel.config.customBody)
      : {
          event: payload.eventType,
          taskId: payload.task?.id || null,
          businessLine: payload.task?.businessLine || null,
          errorCode: payload.task?.errorCode || null,
          summary: payload.summary,
          timestamp: payload.timestamp,
        };
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(8000),
      });
      return {
        ok: res.ok,
        status: res.ok ? 'sent' : 'failed',
        httpStatus: res.status,
        message: res.ok ? `Webhook 推送成功 (HTTP ${res.status})` : `Webhook 返回 HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        ok: false,
        status: 'failed',
        message: `Webhook 请求异常：${err instanceof Error ? err.message : '连接超时'}`,
      };
    }
  }

  if (channel.type === 'feishu') {
    const webhookUrl = (channel.config.webhookUrl || '').trim();
    if (webhookUrl && isSafePublicHttpUrl(webhookUrl)) {
      try {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            msg_type: 'text',
            content: { text: `[AIbase 告警] ${payload.summary}` },
          }),
          signal: AbortSignal.timeout(8000),
        });
        return {
          ok: res.ok,
          status: res.ok ? 'sent' : 'failed',
          httpStatus: res.status,
          message: res.ok ? `飞书机器人推送成功 (HTTP ${res.status})` : `飞书返回 HTTP ${res.status}`,
        };
      } catch (err) {
        return { ok: false, status: 'failed', message: `飞书推送失败：${err instanceof Error ? err.message : '网络异常'}` };
      }
    }
    if (channel.config.appId && channel.config.appSecret) {
      try {
        const tokenRes = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ app_id: channel.config.appId, app_secret: channel.config.appSecret }),
          signal: AbortSignal.timeout(8000),
        });
        const tokenJson = (await tokenRes.json().catch(() => ({}))) as { code?: number; msg?: string };
        const ok = tokenRes.ok && tokenJson.code === 0;
        return {
          ok,
          status: ok ? 'sent' : 'failed',
          httpStatus: tokenRes.status,
          message: ok ? '飞书应用凭证鉴权通过' : `飞书鉴权失败：${tokenJson.msg || `HTTP ${tokenRes.status}`}`,
        };
      } catch (err) {
        return { ok: false, status: 'failed', message: `连接飞书开放平台失败：${err instanceof Error ? err.message : '超时'}` };
      }
    }
    return { ok: false, status: 'failed', message: '飞书通道缺少 Webhook 地址或 AppId/AppSecret' };
  }

  if (channel.type === 'dingtalk') {
    const webhookUrl = (channel.config.webhookUrl || '').trim();
    if (webhookUrl && isSafePublicHttpUrl(webhookUrl)) {
      try {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            msgtype: 'text',
            text: { content: `[AIbase 告警] ${payload.summary}` },
          }),
          signal: AbortSignal.timeout(8000),
        });
        return {
          ok: res.ok,
          status: res.ok ? 'sent' : 'failed',
          httpStatus: res.status,
          message: res.ok ? `钉钉推送成功 (HTTP ${res.status})` : `钉钉返回 HTTP ${res.status}`,
        };
      } catch (err) {
        return { ok: false, status: 'failed', message: `钉钉推送失败：${err instanceof Error ? err.message : '网络异常'}` };
      }
    }
    return { ok: false, status: 'failed', message: '钉钉通道需配置有效的公网 Webhook 地址' };
  }

  return {
    ok: false,
    status: 'failed',
    message: `通道类型 ${channel.type} 尚未配置主动外发地址`,
  };
}

/**
 * 生产级真实 Linux GPU 训练任务脚本组装与 SSH 下发（基于 LLaMA-Factory CLI）
 */
export function buildRealTrainingScript(job: ModelTrainingJob, node: ComputeNode): string {
  const safeId = job.id.replace(/[^a-zA-Z0-9_-]/g, '');
  const cacheDir = /^\/[a-zA-Z0-9._/-]{1,120}$/.test(node.modelCacheDir || '') ? node.modelCacheDir! : '/data/models';
  const outputDir = `${cacheDir.replace(/\/+$/, '')}/checkpoints/${safeId}`;
  const logFile = `/tmp/aibase_train_${safeId}.log`;
  const pidFile = `/tmp/aibase_train_${safeId}.pid`;
  const stage = job.method === 'dpo' ? 'dpo' : 'sft';
  const finetuneType = job.method === 'sft_full' ? 'full' : 'lora';

  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    `mkdir -p ${shellQuote(outputDir)}`,
    `if ! command -v llamafactory-cli >/dev/null 2>&1; then`,
    `  echo "ERROR: 目标节点未安装 llamafactory-cli，请先执行 pip install llamafactory" >&2`,
    `  exit 1`,
    `fi`,
    `nohup llamafactory-cli train \\`,
    `  --stage ${stage} \\`,
    `  --do_train true \\`,
    `  --model_name_or_path ${shellQuote(job.baseModelId)} \\`,
    `  --finetuning_type ${finetuneType} \\`,
    `  --output_dir ${shellQuote(outputDir)} \\`,
    `  --learning_rate ${Number(job.hyperparams.learningRate) || 2e-5} \\`,
    `  --num_train_epochs ${Number(job.hyperparams.epochs) || 3} \\`,
    `  --per_device_train_batch_size ${Number(job.hyperparams.batchSize) || 4} \\`,
    `  --cutoff_len ${Number(job.hyperparams.maxSeqLen) || 4096} \\`,
    `  --lora_rank ${Number(job.hyperparams.loraRank) || 16} \\`,
    `  --overwrite_output_dir true \\`,
    `  > ${shellQuote(logFile)} 2>&1 &`,
    `echo $! > ${shellQuote(pidFile)}`,
    `echo "TRAIN_PID=$(cat ${shellQuote(pidFile)}) OUTPUT_DIR=${outputDir}"`,
  ].join('\n');
}

export async function dispatchRealTrainingAction(params: {
  action: 'start' | 'logs' | 'stop';
  job: ModelTrainingJob;
  node: ComputeNode;
  creds?: NodeSecretRecord;
}): Promise<{ ok: boolean; stdout: string; stderr: string; message: string; outputPath?: string }> {
  const safeId = params.job.id.replace(/[^a-zA-Z0-9_-]/g, '');
  const logFile = `/tmp/aibase_train_${safeId}.log`;
  const pidFile = `/tmp/aibase_train_${safeId}.pid`;
  const cacheDir = /^\/[a-zA-Z0-9._/-]{1,120}$/.test(params.node.modelCacheDir || '') ? params.node.modelCacheDir! : '/data/models';
  const outputPath = `${cacheDir.replace(/\/+$/, '')}/checkpoints/${safeId}`;

  let cmd = '';
  if (params.action === 'start') {
    cmd = buildRealTrainingScript(params.job, params.node);
  } else if (params.action === 'logs') {
    cmd = `tail -n 120 ${shellQuote(logFile)} 2>&1 || echo "暂无训练日志文件"`;
  } else {
    cmd = `if [ -f ${shellQuote(pidFile)} ]; then kill -TERM "$(cat ${shellQuote(pidFile)})" 2>/dev/null || true; rm -f ${shellQuote(pidFile)}; echo "STOPPED"; else echo "NO_PID"; fi`;
  }

  const res = await execSshCommand({
    host: params.node.host,
    port: params.node.sshPort || 22,
    username: params.node.sshUser || 'root',
    creds: params.creds,
    command: cmd,
    timeoutMs: 30000,
  });

  return {
    ok: res.ok,
    stdout: res.stdout,
    stderr: res.stderr,
    outputPath,
    message: res.ok
      ? params.action === 'start'
        ? `已在 ${params.node.host} 下发真实训练进程`
        : params.action === 'logs'
        ? `已拉取训练日志`
        : `已发送停止信号至 ${params.node.host}`
      : res.error || '远端训练指令执行失败',
  };
}

/**
 * 解析当前生效的推理路由（优先运行中的自建部署，其次高优先级已启用渠道）
 */
export function resolveProductionRoute(params: {
  modelId: string;
  deployments: ModelDeployment[];
  computeNodes: ComputeNode[];
  channels: Array<{ id: number; name: string; status: string; priority: number; models: string[]; proxyUrl: string }>;
  channelSecrets: Record<string, string>;
  deploymentSecrets: Record<string, { serviceApiKey?: string }>;
}): {
  modelId: string;
  channelName: string;
  channelId?: number;
  deploymentName?: string;
  nodeHost?: string;
  proxyUrl?: string;
  apiKey?: string;
  isRegisteredSelfHosted: boolean;
} {
  const targetModel = params.modelId;
  const runningDep = params.deployments.find(
    (d) => d.status === 'running' && (d.gatewayModelAlias === targetModel || d.modelId === targetModel)
  );
  if (runningDep) {
    const headNode = params.computeNodes.find((n) => n.id === runningDep.headNodeId);
    return {
      modelId: targetModel,
      channelName: `自建部署 · ${runningDep.name}`,
      channelId: runningDep.mountedChannelId,
      deploymentName: runningDep.name,
      nodeHost: headNode ? `${headNode.name} (${headNode.host})` : runningDep.internalEndpoint,
      proxyUrl: runningDep.internalEndpoint,
      apiKey: params.deploymentSecrets[runningDep.id]?.serviceApiKey || (runningDep.mountedChannelId ? params.channelSecrets[String(runningDep.mountedChannelId)] : undefined),
      isRegisteredSelfHosted: true,
    };
  }
  const enabledChannels = params.channels
    .filter((c) => c.status === 'enabled' && c.models.includes(targetModel))
    .sort((a, b) => b.priority - a.priority);
  const ch = enabledChannels[0];
  if (ch) {
    return {
      modelId: targetModel,
      channelName: ch.name,
      channelId: ch.id,
      proxyUrl: ch.proxyUrl,
      apiKey: params.channelSecrets[String(ch.id)],
      isRegisteredSelfHosted: false,
    };
  }
  return {
    modelId: targetModel,
    channelName: '未绑定上游渠道',
    isRegisteredSelfHosted: false,
  };
}
