import type {
  ComputeNode,
  ModelDeployment,
  ModelTrainingJob,
  NotificationChannel,
  TaskRecord,
} from '../app/types/platform.ts';
import { shellQuote } from '../app/utils/deploymentPlanner.ts';
import {
  normalizeRemoteModelsCatalog,
  type DiscoveredRemoteModelMetadata,
} from '../app/utils/modelConfigRegistry.ts';
import { execSshCommand, isAllowedLinuxHost, type NodeSecretRecord } from './linuxOps.ts';

const RESERVED_INFERENCE_KEYS = new Set(['model', 'messages', 'prompt', 'input']);

function mergeSafeExtraParams(
  base: Record<string, unknown>,
  extra?: Record<string, unknown>
): Record<string, unknown> {
  if (!extra) return base;
  const merged: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    if (!RESERVED_INFERENCE_KEYS.has(k) && v !== undefined && v !== null && v !== '') {
      merged[k] = v;
    }
  }
  return merged;
}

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

export type UpstreamChatContent =
  | string
  | Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    >;

/**
 * 生产级真实上游 OpenAI 兼容推理调用（支持纯文本与 Vision 多模态，绝不伪造模拟文本）
 */
export async function invokeRealUpstreamChat(params: {
  proxyUrl?: string;
  apiKey?: string;
  modelId: string;
  messages: Array<{ role: string; content: UpstreamChatContent }>;
  temperature: number;
  maxTokens: number;
  extraParams?: Record<string, unknown>;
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
    const requestPayload = mergeSafeExtraParams(
      {
        model: params.modelId,
        messages: params.messages,
        temperature: params.temperature,
        max_tokens: params.maxTokens,
      },
      params.extraParams
    );
    // 非流式调用接口强制禁用 SSE stream，避免 JSON 解析异常
    if (requestPayload.stream === true) {
      requestPayload.stream = false;
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
      },
      body: JSON.stringify(requestPayload),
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

function validateUpstreamRouteGuard(params: {
  proxyUrl?: string;
  apiKey?: string;
  modelId: string;
  isRegisteredSelfHosted: boolean;
}): UpstreamCallFailure | null {
  if (!params.proxyUrl) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'ERR_NO_UPSTREAM_CHANNEL',
      message: `模型「${params.modelId}」未绑定任何可用的供应商渠道或自建部署`,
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
      message: `模型「${params.modelId}」关联渠道尚未配置真实 API Key`,
      upstreamLatencyMs: 0,
    };
  }
  return null;
}

/**
 * 生产级真实上游图像生成调用（OpenAI /images/generations 协议）
 */
export async function invokeRealUpstreamImageGen(params: {
  proxyUrl?: string;
  apiKey?: string;
  modelId: string;
  prompt: string;
  size?: string;
  extraParams?: Record<string, unknown>;
  isRegisteredSelfHosted: boolean;
  timeoutMs?: number;
}): Promise<
  | { ok: true; imageUrl: string; revisedPrompt?: string; upstreamLatencyMs: number }
  | UpstreamCallFailure
> {
  const guardErr = validateUpstreamRouteGuard(params);
  if (guardErr) return guardErr;
  const started = Date.now();
  const endpoint = `${params.proxyUrl!.replace(/\/+$/, '')}/images/generations`;
  try {
    const requestPayload = mergeSafeExtraParams(
      {
        model: params.modelId,
        prompt: params.prompt,
        n: 1,
        size: params.size || '1024x1024',
      },
      params.extraParams
    );
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
      },
      body: JSON.stringify(requestPayload),
      signal: AbortSignal.timeout(params.timeoutMs || 60000),
    });
    const elapsed = Math.max(1, Date.now() - started);
    const rawText = await res.text();
    let parsed: {
      data?: Array<{ url?: string; b64_json?: string; revised_prompt?: string }>;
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
        code: 'ERR_UPSTREAM_IMAGE_ERROR',
        message: parsed?.error?.message || `上游生图接口返回 HTTP ${res.status}：${rawText.slice(0, 200)}`,
        upstreamLatencyMs: elapsed,
      };
    }
    const item = parsed?.data?.[0];
    const imageUrl = item?.url
      ? item.url
      : item?.b64_json
      ? `data:image/png;base64,${item.b64_json}`
      : '';
    if (!imageUrl) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'ERR_UPSTREAM_EMPTY_IMAGE',
        message: '上游生图接口返回成功但未包含有效 data[0].url 或 b64_json',
        upstreamLatencyMs: elapsed,
      };
    }
    return {
      ok: true,
      imageUrl,
      revisedPrompt: item?.revised_prompt,
      upstreamLatencyMs: elapsed,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'ERR_UPSTREAM_UNREACHABLE',
      message: `无法连接上游生图服务 ${endpoint}：${err instanceof Error ? err.message : '请求超时'}`,
      upstreamLatencyMs: Math.max(1, Date.now() - started),
    };
  }
}

/**
 * 生产级真实上游语音调用（TTS /audio/speech 或 ASR /audio/transcriptions）
 */
export async function invokeRealUpstreamAudio(params: {
  proxyUrl?: string;
  apiKey?: string;
  modelId: string;
  subtask: 'tts' | 'asr';
  inputText: string;
  inputAudioUrl?: string;
  voice?: string;
  isRegisteredSelfHosted: boolean;
  timeoutMs?: number;
}): Promise<
  | {
      ok: true;
      text: string;
      audioDataUrl?: string;
      durationSec?: number;
      upstreamLatencyMs: number;
    }
  | UpstreamCallFailure
> {
  const guardErr = validateUpstreamRouteGuard(params);
  if (guardErr) return guardErr;
  const started = Date.now();
  const baseUrl = params.proxyUrl!.replace(/\/+$/, '');

  if (params.subtask === 'asr') {
    const endpoint = `${baseUrl}/audio/transcriptions`;
    try {
      let audioBytes: Uint8Array | null = null;
      let mime = 'audio/wav';
      let filename = 'sample.wav';
      if (params.inputAudioUrl) {
        if (params.inputAudioUrl.startsWith('data:audio/')) {
          const commaIdx = params.inputAudioUrl.indexOf(',');
          const header = params.inputAudioUrl.slice(0, commaIdx);
          const m = header.match(/^data:(audio\/[a-z0-9.+-]+);base64$/i);
          if (m) mime = m[1];
          audioBytes = Uint8Array.from(Buffer.from(params.inputAudioUrl.slice(commaIdx + 1), 'base64'));
        } else if (isSafePublicHttpUrl(params.inputAudioUrl)) {
          const audioRes = await fetch(params.inputAudioUrl, { signal: AbortSignal.timeout(15000) });
          if (audioRes.ok) {
            const arrBuf = await audioRes.arrayBuffer();
            audioBytes = new Uint8Array(arrBuf);
            mime = audioRes.headers.get('content-type') || 'audio/wav';
            if (mime.includes('mpeg') || mime.includes('mp3')) filename = 'sample.mp3';
          }
        }
      }
      if (!audioBytes || audioBytes.byteLength === 0) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'ERR_MISSING_AUDIO_SOURCE',
          message: 'ASR 评测样本缺少可访问的公网音频链接或 Base64 音频数据',
          upstreamLatencyMs: Math.max(1, Date.now() - started),
        };
      }
      const form = new FormData();
      form.append('model', params.modelId);
      form.append('file', new Blob([Buffer.from(audioBytes)], { type: mime }), filename);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
        },
        body: form,
        signal: AbortSignal.timeout(params.timeoutMs || 45000),
      });
      const elapsed = Math.max(1, Date.now() - started);
      const rawText = await res.text();
      let parsed: { text?: string; error?: { message?: string } } | null = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
      if (!res.ok) {
        return {
          ok: false,
          httpStatus: res.status >= 400 && res.status < 600 ? res.status : 502,
          code: 'ERR_UPSTREAM_ASR_ERROR',
          message: parsed?.error?.message || `上游 ASR 接口返回 HTTP ${res.status}`,
          upstreamLatencyMs: elapsed,
        };
      }
      return {
        ok: true,
        text: (parsed?.text || rawText || '').trim(),
        audioDataUrl: params.inputAudioUrl,
        upstreamLatencyMs: elapsed,
      };
    } catch (err) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'ERR_UPSTREAM_UNREACHABLE',
        message: `无法连接上游 ASR 服务 ${endpoint}：${err instanceof Error ? err.message : '请求超时'}`,
        upstreamLatencyMs: Math.max(1, Date.now() - started),
      };
    }
  }

  // TTS 合成
  const endpoint = `${baseUrl}/audio/speech`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: params.modelId,
        input: params.inputText,
        voice: params.voice || 'alloy',
        response_format: 'mp3',
      }),
      signal: AbortSignal.timeout(params.timeoutMs || 45000),
    });
    const elapsed = Math.max(1, Date.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        httpStatus: res.status >= 400 && res.status < 600 ? res.status : 502,
        code: 'ERR_UPSTREAM_TTS_ERROR',
        message: `上游 TTS 接口返回 HTTP ${res.status}：${errText.slice(0, 200)}`,
        upstreamLatencyMs: elapsed,
      };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const mime = (res.headers.get('content-type') || 'audio/mpeg').split(';')[0];
    const audioDataUrl = `data:${mime};base64,${buf.toString('base64')}`;
    const estDurationSec = Number(Math.max(1.5, Math.min(30, params.inputText.length * 0.14)).toFixed(1));
    return {
      ok: true,
      text: params.inputText,
      audioDataUrl,
      durationSec: estDurationSec,
      upstreamLatencyMs: elapsed,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'ERR_UPSTREAM_UNREACHABLE',
      message: `无法连接上游 TTS 服务 ${endpoint}：${err instanceof Error ? err.message : '请求超时'}`,
      upstreamLatencyMs: Math.max(1, Date.now() - started),
    };
  }
}

/**
 * 生产级真实上游视频生成调用（OpenAI/Kling/Seedance 兼容 /videos/generations）
 */
export async function invokeRealUpstreamVideo(params: {
  proxyUrl?: string;
  apiKey?: string;
  modelId: string;
  prompt: string;
  imageUrl?: string;
  durationSec?: number;
  aspectRatio?: string;
  isRegisteredSelfHosted: boolean;
  timeoutMs?: number;
}): Promise<
  | { ok: true; videoUrl: string; coverImageUrl?: string; upstreamLatencyMs: number }
  | UpstreamCallFailure
> {
  const guardErr = validateUpstreamRouteGuard(params);
  if (guardErr) return guardErr;
  const started = Date.now();
  const endpoint = `${params.proxyUrl!.replace(/\/+$/, '')}/videos/generations`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: params.modelId,
        prompt: params.prompt,
        ...(params.imageUrl && isSafePublicHttpUrl(params.imageUrl) ? { image_url: params.imageUrl } : {}),
        duration: params.durationSec || 5,
        aspect_ratio: params.aspectRatio || '16:9',
      }),
      signal: AbortSignal.timeout(params.timeoutMs || 90000),
    });
    const elapsed = Math.max(1, Date.now() - started);
    const rawText = await res.text();
    let parsed: {
      data?: Array<{ url?: string; video_url?: string; cover_image_url?: string }>;
      url?: string;
      video_url?: string;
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
        code: 'ERR_UPSTREAM_VIDEO_ERROR',
        message: parsed?.error?.message || `上游视频生成接口返回 HTTP ${res.status}：${rawText.slice(0, 200)}`,
        upstreamLatencyMs: elapsed,
      };
    }
    const videoUrl = parsed?.data?.[0]?.video_url || parsed?.data?.[0]?.url || parsed?.video_url || parsed?.url || '';
    if (!videoUrl) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'ERR_UPSTREAM_EMPTY_VIDEO',
        message: '上游视频接口返回成功但未包含有效视频地址（若为异步任务网关请配置同步代理端点）',
        upstreamLatencyMs: elapsed,
      };
    }
    return {
      ok: true,
      videoUrl,
      coverImageUrl: parsed?.data?.[0]?.cover_image_url,
      upstreamLatencyMs: elapsed,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'ERR_UPSTREAM_UNREACHABLE',
      message: `无法连接上游视频生成服务 ${endpoint}：${err instanceof Error ? err.message : '请求超时'}`,
      upstreamLatencyMs: Math.max(1, Date.now() - started),
    };
  }
}

function cosineSim(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * 生产级真实上游向量/重排评测调用（优先对 rerank 模型调 /rerank，对 embedding 模型调 /embeddings 并计算真实余弦相似度排序）
 */
export async function invokeRealUpstreamRetrieval(params: {
  proxyUrl?: string;
  apiKey?: string;
  modelId: string;
  query: string;
  candidates: Array<{ id: string; text: string }>;
  isRegisteredSelfHosted: boolean;
  timeoutMs?: number;
}): Promise<
  | {
      ok: true;
      rankedIds: string[];
      scoresById: Record<string, number>;
      promptTokens: number;
      upstreamLatencyMs: number;
    }
  | UpstreamCallFailure
> {
  const guardErr = validateUpstreamRouteGuard(params);
  if (guardErr) return guardErr;
  const started = Date.now();
  const baseUrl = params.proxyUrl!.replace(/\/+$/, '');
  const isReranker = /rerank/i.test(params.modelId);

  if (isReranker) {
    const endpoint = `${baseUrl}/rerank`;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: params.modelId,
          query: params.query,
          documents: params.candidates.map((c) => c.text),
          top_n: params.candidates.length,
        }),
        signal: AbortSignal.timeout(params.timeoutMs || 30000),
      });
      const elapsed = Math.max(1, Date.now() - started);
      if (res.ok) {
        const parsed = (await res.json().catch(() => ({}))) as {
          results?: Array<{ index: number; relevance_score: number }>;
        };
        if (Array.isArray(parsed.results) && parsed.results.length > 0) {
          const sorted = [...parsed.results].sort((a, b) => b.relevance_score - a.relevance_score);
          const rankedIds: string[] = [];
          const scoresById: Record<string, number> = {};
          for (const item of sorted) {
            const doc = params.candidates[item.index];
            if (doc) {
              rankedIds.push(doc.id);
              scoresById[doc.id] = Number(item.relevance_score.toFixed(4));
            }
          }
          return {
            ok: true,
            rankedIds,
            scoresById,
            promptTokens: Math.max(24, Math.round((params.query.length + params.candidates.reduce((s, c) => s + c.text.length, 0)) * 0.5)),
            upstreamLatencyMs: elapsed,
          };
        }
      }
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        httpStatus: res.status >= 400 && res.status < 600 ? res.status : 502,
        code: 'ERR_UPSTREAM_RERANK_ERROR',
        message: `上游 Rerank 接口返回 HTTP ${res.status}：${errText.slice(0, 200)}`,
        upstreamLatencyMs: elapsed,
      };
    } catch (err) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'ERR_UPSTREAM_UNREACHABLE',
        message: `无法连接上游 Rerank 服务 ${endpoint}：${err instanceof Error ? err.message : '请求超时'}`,
        upstreamLatencyMs: Math.max(1, Date.now() - started),
      };
    }
  }

  const endpoint = `${baseUrl}/embeddings`;
  try {
    const inputs = [params.query, ...params.candidates.map((c) => c.text)];
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: params.modelId,
        input: inputs,
      }),
      signal: AbortSignal.timeout(params.timeoutMs || 30000),
    });
    const elapsed = Math.max(1, Date.now() - started);
    const rawText = await res.text();
    let parsed: {
      data?: Array<{ index?: number; embedding?: number[] }>;
      usage?: { prompt_tokens?: number };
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
        code: 'ERR_UPSTREAM_EMBEDDING_ERROR',
        message: parsed?.error?.message || `上游 Embeddings 接口返回 HTTP ${res.status}：${rawText.slice(0, 200)}`,
        upstreamLatencyMs: elapsed,
      };
    }
    const vectors = (parsed?.data || [])
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((d) => d.embedding || []);
    if (vectors.length < params.candidates.length + 1 || vectors[0].length === 0) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'ERR_UPSTREAM_EMPTY_EMBEDDING',
        message: '上游 Embeddings 接口返回的向量维度不足以完成候选取排',
        upstreamLatencyMs: elapsed,
      };
    }
    const queryVec = vectors[0];
    const scored = params.candidates.map((c, idx) => ({
      id: c.id,
      score: cosineSim(queryVec, vectors[idx + 1] || []),
    }));
    scored.sort((a, b) => b.score - a.score);
    const scoresById: Record<string, number> = {};
    for (const item of scored) {
      scoresById[item.id] = Number(item.score.toFixed(4));
    }
    return {
      ok: true,
      rankedIds: scored.map((item) => item.id),
      scoresById,
      promptTokens: Number(parsed?.usage?.prompt_tokens) || Math.max(24, Math.round(inputs.join('').length * 0.5)),
      upstreamLatencyMs: elapsed,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'ERR_UPSTREAM_UNREACHABLE',
      message: `无法连接上游 Embeddings 服务 ${endpoint}：${err instanceof Error ? err.message : '请求超时'}`,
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
 * 生产级上游渠道模型列表与基础信息拉取（OpenAI / OpenRouter / Fireworks / 火山方舟 / 阿里云百炼 / vLLM）
 */
export async function fetchRealUpstreamModelCatalog(params: {
  proxyUrl?: string;
  apiKey?: string;
  provider: string;
  isRegisteredSelfHosted: boolean;
  timeoutMs?: number;
}): Promise<
  | { ok: true; models: DiscoveredRemoteModelMetadata[]; latencyMs: number }
  | { ok: false; httpStatus: number; error: string; latencyMs: number }
> {
  const started = Date.now();
  if (!params.proxyUrl || !isAllowedUpstreamEndpoint(params.proxyUrl, params.isRegisteredSelfHosted)) {
    return {
      ok: false,
      httpStatus: 400,
      error: '渠道代理地址不合法或未通过出网安全校验',
      latencyMs: 0,
    };
  }
  const endpoint = `${params.proxyUrl.replace(/\/+$/, '')}/models`;
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
      },
      signal: AbortSignal.timeout(params.timeoutMs || 15000),
    });
    const elapsed = Math.max(1, Date.now() - started);
    const rawText = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status >= 400 && res.status < 600 ? res.status : 502,
        error: `上游 /models 接口返回 HTTP ${res.status}：${rawText.slice(0, 180)}`,
        latencyMs: elapsed,
      };
    }
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        httpStatus: 502,
        error: '上游 /models 返回了非 JSON 响应内容',
        latencyMs: elapsed,
      };
    }
    const models = normalizeRemoteModelsCatalog(parsed, params.provider, 'remote_api');
    return { ok: true, models, latencyMs: elapsed };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 502,
      error: `无法连接上游 ${endpoint}：${err instanceof Error ? err.message : '请求超时'}`,
      latencyMs: Math.max(1, Date.now() - started),
    };
  }
}

/**
 * 解析当前生效的推理路由（优先运行中的自建部署，其次优先选择已配置真实密钥的高优已启用渠道）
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
  const targetModel = (params.modelId || '').trim();
  const targetLower = targetModel.toLowerCase();
  const runningDep = params.deployments.find(
    (d) =>
      d.status === 'running' &&
      (d.gatewayModelAlias?.trim() === targetModel || d.modelId?.trim() === targetModel)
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
      apiKey:
        params.deploymentSecrets[runningDep.id]?.serviceApiKey ||
        (runningDep.mountedChannelId ? params.channelSecrets[String(runningDep.mountedChannelId)] : undefined),
      isRegisteredSelfHosted: true,
    };
  }

  // 先做精确去空格匹配，若无再做大小写无关兜底；同时优先选择服务端真实存在 API Key 的渠道
  const matchesChannel = (c: { status: string; models: string[] }, exact: boolean) =>
    c.status === 'enabled' &&
    Array.isArray(c.models) &&
    c.models.some((m) => (exact ? m.trim() === targetModel : m.trim().toLowerCase() === targetLower));

  let enabledChannels = params.channels.filter((c) => matchesChannel(c, true));
  if (enabledChannels.length === 0 && targetLower) {
    enabledChannels = params.channels.filter((c) => matchesChannel(c, false));
  }

  enabledChannels.sort((a, b) => {
    const aHasKey = Boolean(params.channelSecrets[String(a.id)]?.trim());
    const bHasKey = Boolean(params.channelSecrets[String(b.id)]?.trim());
    if (aHasKey !== bHasKey) return Number(bHasKey) - Number(aHasKey);
    return b.priority - a.priority;
  });

  const ch = enabledChannels[0];
  if (ch) {
    return {
      modelId: targetModel,
      channelName: ch.name,
      channelId: ch.id,
      proxyUrl: ch.proxyUrl,
      apiKey: params.channelSecrets[String(ch.id)]?.trim() || undefined,
      isRegisteredSelfHosted: false,
    };
  }
  return {
    modelId: targetModel,
    channelName: '未绑定上游渠道',
    isRegisteredSelfHosted: false,
  };
}
