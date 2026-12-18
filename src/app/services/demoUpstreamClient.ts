import type {
  ModelConfig,
  ModelProviderChannel,
  PlatformDatabase,
} from '../types/platform';
import {
  buildActiveHyperparamPayload,
  buildFallbackCatalogForChannel,
  normalizeRemoteModelsCatalog,
  type DiscoveredRemoteModelMetadata,
} from '../utils/modelConfigRegistry';

const DEMO_CHANNEL_SECRETS_STORAGE_KEY = 'aibase_demo_channel_secrets_v1';

function readDemoSecretMap(): Record<string, string> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(DEMO_CHANNEL_SECRETS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeDemoSecretMap(map: Record<string, string>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(DEMO_CHANNEL_SECRETS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 忽略浏览器配额异常
  }
}

export function saveDemoChannelSecret(channelId: number, apiKey: string): void {
  const clean = apiKey.trim();
  if (!clean) return;
  const map = readDemoSecretMap();
  map[String(channelId)] = clean;
  writeDemoSecretMap(map);
}

export function getDemoChannelSecret(channelId: number): string | undefined {
  const map = readDemoSecretMap();
  const val = map[String(channelId)];
  return val && val.trim() ? val.trim() : undefined;
}

export function deleteDemoChannelSecret(channelId: number): void {
  const map = readDemoSecretMap();
  if (String(channelId) in map) {
    delete map[String(channelId)];
    writeDemoSecretMap(map);
  }
}

export function hasRealDemoChannelSecret(channelId: number): boolean {
  return Boolean(getDemoChannelSecret(channelId));
}

export function resolveDemoUpstreamChannel(
  db: PlatformDatabase,
  modelId: string
): { channel?: ModelProviderChannel; apiKey?: string; model?: ModelConfig } {
  const cleanId = (modelId || '').trim();
  const model = db.models.find((m) => m.id.trim() === cleanId) || db.models.find((m) => m.id.toLowerCase() === cleanId.toLowerCase());
  const candidates = (db.channels || [])
    .filter((c) => c.status === 'enabled' && c.models.some((m) => m.trim() === cleanId || m.trim().toLowerCase() === cleanId.toLowerCase()))
    .sort((a, b) => {
      const aHas = Boolean(getDemoChannelSecret(a.id));
      const bHas = Boolean(getDemoChannelSecret(b.id));
      if (aHas !== bHas) return Number(bHas) - Number(aHas);
      return b.priority - a.priority;
    });
  const channel = candidates[0];
  return {
    channel,
    apiKey: channel ? getDemoChannelSecret(channel.id) : undefined,
    model,
  };
}

export interface DemoUpstreamCallResult {
  ok: true;
  output: string;
  mediaUrl?: string;
  latencyMs: number;
  channelName: string;
  promptTokens?: number;
  completionTokens?: number;
}

export interface DemoUpstreamCallError {
  ok: false;
  errorReason: string;
  channelName?: string;
  latencyMs: number;
}

const RESERVED_KEYS = new Set(['model', 'messages', 'prompt', 'input']);

function mergeSafeParams(base: Record<string, unknown>, extra: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    if (!RESERVED_KEYS.has(k) && v !== undefined && v !== null && v !== '') {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Demo 模式「真实上游优先」模型调用：
 * - 当对应模型绑定了有效渠道且用户在本地填写了真实 API Key 时，优先向真实上游发起浏览器请求；
 * - 仅当未配置真实密钥或真实上游请求报错（CORS / 鉴权 / 网络 / 5xx）时返回 ok: false，由上层降级为 Demo 模拟输出并附带明确原因。
 */
export async function invokeDemoUpstreamRealFirst(params: {
  db: PlatformDatabase;
  modelId: string;
  capabilityCategory: 'text' | 'img' | 'audio' | 'video';
  prompt: string;
  systemPrompt?: string;
  overrides?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<DemoUpstreamCallResult | DemoUpstreamCallError> {
  const started = Date.now();
  const { channel, apiKey, model } = resolveDemoUpstreamChannel(params.db, params.modelId);
  if (!channel) {
    return {
      ok: false,
      errorReason: `模型「${params.modelId}」未绑定任何已启用的供应商渠道`,
      latencyMs: 0,
    };
  }
  if (!channel.proxyUrl || !/^https?:\/\//i.test(channel.proxyUrl.trim())) {
    return {
      ok: false,
      channelName: channel.name,
      errorReason: `渠道「${channel.name}」代理地址格式无效`,
      latencyMs: 0,
    };
  }
  if (!apiKey) {
    return {
      ok: false,
      channelName: channel.name,
      errorReason: `渠道「${channel.name}」尚未在本地录入真实 API Key（演示占位密钥无法发起真实请求）`,
      latencyMs: 0,
    };
  }

  const baseUrl = channel.proxyUrl.trim().replace(/\/+$/, '');
  const activeParams = buildActiveHyperparamPayload(model, params.overrides);
  const effectiveCategory =
    model?.type === '生图模型' || params.capabilityCategory === 'img'
      ? 'img'
      : model?.type === '语音模型' || params.capabilityCategory === 'audio'
        ? 'audio'
        : model?.type === '视频模型' || params.capabilityCategory === 'video'
          ? 'video'
          : 'text';

  try {
    if (effectiveCategory === 'img') {
      const body = mergeSafeParams(
        { model: params.modelId, prompt: params.prompt, n: 1, size: '1024x1024' },
        activeParams
      );
      const res = await fetch(`${baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(params.timeoutMs || 30000),
      });
      const elapsed = Math.max(1, Date.now() - started);
      const rawText = await res.text();
      if (!res.ok) {
        return {
          ok: false,
          channelName: channel.name,
          errorReason: `上游生图接口返回 HTTP ${res.status}：${rawText.slice(0, 140)}`,
          latencyMs: elapsed,
        };
      }
      const parsed = JSON.parse(rawText) as { data?: Array<{ url?: string; b64_json?: string; revised_prompt?: string }> };
      const item = parsed?.data?.[0];
      const mediaUrl = item?.url || (item?.b64_json ? `data:image/png;base64,${item.b64_json}` : '');
      if (!mediaUrl) {
        return {
          ok: false,
          channelName: channel.name,
          errorReason: '上游生图响应未包含有效图片地址',
          latencyMs: elapsed,
        };
      }
      return {
        ok: true,
        output: item?.revised_prompt ? `${item.revised_prompt}\n图片地址：${mediaUrl}` : `已通过真实渠道「${channel.name}」生成图片：${mediaUrl}`,
        mediaUrl,
        latencyMs: elapsed,
        channelName: channel.name,
      };
    }

    if (effectiveCategory === 'audio') {
      const body = mergeSafeParams(
        {
          model: params.modelId,
          input: params.prompt,
          voice: String(activeParams.voice || 'alloy'),
          response_format: String(activeParams.response_audio_format || 'mp3'),
        },
        activeParams
      );
      delete body.response_audio_format;
      const res = await fetch(`${baseUrl}/audio/speech`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(params.timeoutMs || 25000),
      });
      const elapsed = Math.max(1, Date.now() - started);
      if (!res.ok) {
        const rawText = await res.text().catch(() => '');
        return {
          ok: false,
          channelName: channel.name,
          errorReason: `上游语音接口返回 HTTP ${res.status}：${rawText.slice(0, 140)}`,
          latencyMs: elapsed,
        };
      }
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(blob);
      });
      return {
        ok: true,
        output: `已通过真实渠道「${channel.name}」合成语音（${Math.round(blob.size / 1024)} KB）`,
        mediaUrl: dataUrl,
        latencyMs: elapsed,
        channelName: channel.name,
      };
    }

    if (effectiveCategory === 'video') {
      const body = mergeSafeParams(
        { model: params.modelId, prompt: params.prompt },
        activeParams
      );
      const res = await fetch(`${baseUrl}/videos/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(params.timeoutMs || 35000),
      });
      const elapsed = Math.max(1, Date.now() - started);
      const rawText = await res.text();
      if (!res.ok) {
        return {
          ok: false,
          channelName: channel.name,
          errorReason: `上游视频接口返回 HTTP ${res.status}：${rawText.slice(0, 140)}`,
          latencyMs: elapsed,
        };
      }
      const parsed = JSON.parse(rawText) as { url?: string; data?: Array<{ url?: string }>; id?: string };
      const mediaUrl = parsed?.url || parsed?.data?.[0]?.url;
      return {
        ok: true,
        output: mediaUrl
          ? `已通过真实渠道「${channel.name}」生成视频：${mediaUrl}`
          : `已向真实渠道「${channel.name}」提交视频任务（ID: ${parsed?.id || 'accepted'}）`,
        mediaUrl,
        latencyMs: elapsed,
        channelName: channel.name,
      };
    }

    // 默认文本 / 多模态对话
    const messages = [
      ...(params.systemPrompt ? [{ role: 'system', content: params.systemPrompt }] : []),
      { role: 'user', content: params.prompt },
    ];
    const body = mergeSafeParams(
      {
        model: params.modelId,
        messages,
        temperature: 0.7,
        max_tokens: 1024,
        stream: false,
      },
      activeParams
    );
    // 强制关闭 stream 以便读取完整 JSON 响应
    body.stream = false;

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(params.timeoutMs || 25000),
    });
    const elapsed = Math.max(1, Date.now() - started);
    const rawText = await res.text();
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const errJson = JSON.parse(rawText);
        if (errJson?.error?.message) msg = errJson.error.message;
      } catch {
        msg = `${msg}：${rawText.slice(0, 140)}`;
      }
      return {
        ok: false,
        channelName: channel.name,
        errorReason: `渠道「${channel.name}」返回错误：${msg}`,
        latencyMs: elapsed,
      };
    }
    const parsed = JSON.parse(rawText) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = parsed?.choices?.[0]?.message?.content;
    if (!content) {
      return {
        ok: false,
        channelName: channel.name,
        errorReason: '上游返回成功但 choices[0].message.content 为空',
        latencyMs: elapsed,
      };
    }
    return {
      ok: true,
      output: content,
      latencyMs: elapsed,
      channelName: channel.name,
      promptTokens: parsed?.usage?.prompt_tokens,
      completionTokens: parsed?.usage?.completion_tokens,
    };
  } catch (err) {
    return {
      ok: false,
      channelName: channel.name,
      errorReason: `请求渠道「${channel.name}」失败（${err instanceof Error ? err.message : '网络异常或浏览器 CORS 限制'}）`,
      latencyMs: Math.max(1, Date.now() - started),
    };
  }
}

/**
 * Demo 模式拉取渠道模型目录（优先尝试真实 GET /models，失败后降级至模型元数据推断目录并标明原因）
 */
export async function fetchDemoChannelModelsRealFirst(
  channel: ModelProviderChannel
): Promise<{
  ok: boolean;
  models: DiscoveredRemoteModelMetadata[];
  source: 'remote_api' | 'catalog_fallback';
  fallbackReason?: string;
}> {
  const apiKey = getDemoChannelSecret(channel.id);
  const baseUrl = (channel.proxyUrl || '').trim().replace(/\/+$/, '');
  if (baseUrl && /^https?:\/\//i.test(baseUrl)) {
    try {
      const headers: Record<string, string> = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await fetch(`${baseUrl}/models`, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const json = await res.json();
        const models = normalizeRemoteModelsCatalog(json, channel.provider, 'remote_api');
        if (models.length > 0) {
          return { ok: true, models, source: 'remote_api' };
        }
      }
      const fallback = buildFallbackCatalogForChannel(channel);
      return {
        ok: true,
        models: fallback,
        source: 'catalog_fallback',
        fallbackReason: `真实上游 /models 返回 HTTP ${res.status}，已切换为 Demo 内置目录推导（${fallback.length} 个已挂载模型）`,
      };
    } catch (err) {
      const fallback = buildFallbackCatalogForChannel(channel);
      return {
        ok: true,
        models: fallback,
        source: 'catalog_fallback',
        fallbackReason: `浏览器直连 ${baseUrl}/models 失败（${err instanceof Error ? err.message : 'CORS/网络受限'}），已降级为 Demo 目录推导`,
      };
    }
  }
  const fallback = buildFallbackCatalogForChannel(channel);
  return {
    ok: true,
    models: fallback,
    source: 'catalog_fallback',
    fallbackReason: '当前渠道未配置可访问地址，已使用 Demo 目录推导',
  };
}
