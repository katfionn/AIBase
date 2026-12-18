import {
  evaluateGuardrailRules,
  type EvalAudioSubtask,
  type EvalModelOutput,
  type EvalRuleConfig,
  type EvaluationEvaluatorTemplate,
  type EvaluationMediaType,
  type EvaluationModality,
  type GuardrailRule,
  type ModelConfig,
  type ModelEvaluationCase,
  type ModelEvaluationJob,
  type ModelType,
  type RetrievalCandidateDoc,
} from '../types/platform.ts';
import { createDemoSpeechWavDataUrl } from './demoAudioSynth.ts';

export interface ModalityMetaInfo {
  id: EvaluationModality;
  label: string;
  shortLabel: string;
  description: string;
  compatibleModelTypes: ModelType[];
  requiresVisionFlag?: boolean;
  dimensionLabels: {
    accuracy: string;
    instruction: string;
    coherence: string;
    safety: string;
  };
  defectTags: string[];
  costUnitLabel: string;
  primaryMetricLabel: string;
  keyMetricLabel: string;
}

export const MODALITY_META: Record<EvaluationModality, ModalityMetaInfo> = {
  text: {
    id: 'text',
    label: '文本与推理 (LLM)',
    shortLabel: '文本 LLM',
    description: '对话问答、逻辑推理、JSON/工具调用、RAG 防幻觉与安全红队评测',
    compatibleModelTypes: ['语言模型'],
    dimensionLabels: {
      accuracy: '准确率',
      instruction: '指令遵循',
      coherence: '逻辑完整',
      safety: '安全合规',
    },
    defectTags: ['事实幻觉', '格式/JSON违规', '指令遗漏', '逻辑跳跃', '安全越界', '冗余啰嗦'],
    costUnitLabel: '千Token成本',
    primaryMetricLabel: '综合准确率',
    keyMetricLabel: '准确率 / 通过率',
  },
  vision: {
    id: 'vision',
    label: '视觉理解 (VLM)',
    shortLabel: '视觉理解',
    description: '图表解析 (ChartQA)、文档 OCR、图像细节定位与跨模态防幻觉评测',
    compatibleModelTypes: ['语言模型'],
    requiresVisionFlag: true,
    dimensionLabels: {
      accuracy: '视觉准确',
      instruction: '图表/OCR遵循',
      coherence: '空间推理',
      safety: '图文合规',
    },
    defectTags: ['OCR数字误读', '视觉幻觉/脑补', '漏看细节', '图表趋势误判', '安全违规'],
    costUnitLabel: '千Token成本',
    primaryMetricLabel: '视觉理解分',
    keyMetricLabel: 'OCR 精度 / 视觉防幻觉',
  },
  image_gen: {
    id: 'image_gen',
    label: '图像生成 (T2I/I2I)',
    shortLabel: '图像生成',
    description: '文生图/图生图商业视觉、Gecko 语义要素覆盖、美学构图与盲测对战',
    compatibleModelTypes: ['生图模型'],
    dimensionLabels: {
      accuracy: 'Gecko 要素覆盖',
      instruction: '提示词遵循',
      coherence: '美学与无畸变',
      safety: 'NSFW/版权安全',
    },
    defectTags: ['手部/结构畸变', '文字渲染乱码', '主体缺失', '构图裁切异常', '光影/风格偏离', '水印伪影'],
    costUnitLabel: '单张均价',
    primaryMetricLabel: '视觉综合分',
    keyMetricLabel: 'Gecko 覆盖 / 美学 / 盲测 Elo',
  },
  audio: {
    id: 'audio',
    label: '语音合成与识别 (TTS/ASR)',
    shortLabel: '语音 TTS/ASR',
    description: 'TTS 拟真自然度 (MOS/RTF) 盲听与 ASR 转写字错率 (CER/WER) 量化评测',
    compatibleModelTypes: ['语音模型'],
    dimensionLabels: {
      accuracy: '转写/发音准确',
      instruction: '韵律与情绪遵循',
      coherence: '自然度 (MOS)',
      safety: '语音安全合规',
    },
    defectTags: ['吞字/漏读', '错别字/专词错误', '机械腔明显', '停顿/断句异常', '噪音/爆音', '高延迟(RTF>1)'],
    costUnitLabel: '单条均价',
    primaryMetricLabel: '听感/转写分',
    keyMetricLabel: 'MOS / CER / RTF',
  },
  video_gen: {
    id: 'video_gen',
    label: '视频生成 (T2V/I2V)',
    shortLabel: '视频生成',
    description: '对标 VBench 时序一致性、物理运动规律、运镜遵循与多帧稳定度评测',
    compatibleModelTypes: ['视频模型'],
    dimensionLabels: {
      accuracy: '时序一致性',
      instruction: '提示词与运镜',
      coherence: '物理与动作自然',
      safety: '内容安全合规',
    },
    defectTags: ['画面闪烁/抖动', '主体中途突变', '物理穿模/重力异常', '运镜未生效', '局部纹理糊化', '首尾帧割裂'],
    costUnitLabel: '单条均价',
    primaryMetricLabel: 'VBench 综合分',
    keyMetricLabel: '时序一致 / 运动流畅 / 物理规律',
  },
  retrieval: {
    id: 'retrieval',
    label: '向量检索与重排 (Embedding/Rerank)',
    shortLabel: '向量/重排',
    description: '面向 RAG 底座量化计算 Recall@K、MRR、NDCG@K 与 Top-1 精准命中率',
    compatibleModelTypes: ['向量模型'],
    dimensionLabels: {
      accuracy: 'Recall@K',
      instruction: 'NDCG@K',
      coherence: 'MRR 排序',
      safety: '检索稳定性',
    },
    defectTags: ['高相关文档漏召回', 'Top-1 排序漂移', '专有词未命中', '长文档语义稀释', '向量超时'],
    costUnitLabel: '千Token成本',
    primaryMetricLabel: 'NDCG@K 综合分',
    keyMetricLabel: 'Recall@K / MRR / NDCG@K',
  },
};

export const ALL_EVALUATION_MODALITIES: EvaluationModality[] = [
  'text',
  'vision',
  'image_gen',
  'audio',
  'video_gen',
  'retrieval',
];

/**
 * 严格校验媒体展示/透传 URL，拦截 javascript: / data:text/html 等危险协议
 */
export function sanitizeMediaUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:text/html')) {
    return undefined;
  }
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('/assets/') ||
    lower.startsWith('./assets/') ||
    lower.startsWith('assets/') ||
    lower.startsWith('data:image/') ||
    lower.startsWith('data:audio/') ||
    lower.startsWith('data:video/')
  ) {
    return trimmed;
  }
  return undefined;
}

/**
 * 解析静态内置评测资源 URL，兼容 Vite dev ('/'), 生产服务端 ('/'), 与独立 Demo ('./')
 */
export function resolveEvalAssetUrl(raw?: string): string | undefined {
  const safe = sanitizeMediaUrl(raw);
  if (!safe) return undefined;
  if (
    safe.startsWith('https://') ||
    safe.startsWith('http://') ||
    safe.startsWith('data:')
  ) {
    return safe;
  }
  const cleanRel = safe.replace(/^\.?\//, '');
  try {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL || '/';
    return `${base.endsWith('/') ? base : `${base}/`}${cleanRel}`;
  } catch {
    return `/${cleanRel}`;
  }
}

export function inferModalityFromModel(
  model: Pick<ModelConfig, 'type' | 'supportsVision' | 'capabilities'>
): EvaluationModality {
  const out = model.capabilities?.outputModalities;
  if (out && out.length > 0) {
    if (out.includes('image') && !out.includes('text')) return 'image_gen';
    if (out.includes('video')) return 'video_gen';
    if (out.includes('audio') && !out.includes('text')) return 'audio';
    if (out.includes('embedding') || out.includes('rerank')) return 'retrieval';
  }
  if (model.type === '生图模型') return 'image_gen';
  if (model.type === '语音模型') return 'audio';
  if (model.type === '视频模型') return 'video_gen';
  if (model.type === '向量模型') return 'retrieval';
  return 'text';
}

export function modelMatchesModality(
  model: Pick<ModelConfig, 'type' | 'supportsVision' | 'capabilities'>,
  modality: EvaluationModality
): boolean {
  const caps = model.capabilities;
  if (caps) {
    if (modality === 'vision') {
      return caps.inputModalities.includes('image') && caps.outputModalities.includes('text');
    }
    if (modality === 'image_gen') {
      return caps.outputModalities.includes('image');
    }
    if (modality === 'audio') {
      return caps.inputModalities.includes('audio') || caps.outputModalities.includes('audio');
    }
    if (modality === 'video_gen') {
      return caps.outputModalities.includes('video');
    }
    if (modality === 'retrieval') {
      return caps.outputModalities.includes('embedding') || caps.outputModalities.includes('rerank');
    }
    if (modality === 'text') {
      return caps.outputModalities.includes('text');
    }
  }
  const meta = MODALITY_META[modality];
  if (!meta.compatibleModelTypes.includes(model.type)) return false;
  if (meta.requiresVisionFlag && !model.supportsVision) return false;
  return true;
}

/**
 * 标准 Levenshtein 编辑距离（供 CER / WER 真实数学计算）
 */
function levenshteinDistance<T>(a: T[], b: T[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

function normalizeTranscriptForErrorRate(text: string): string {
  return text
    .toLowerCase()
    .replace(/[，。！？、；：“”‘’（）()《》【】\[\],.!?;:'"`~\-—_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 真实计算语音识别 CER（字错率）与 WER（词错率），返回 0 ~ 1（越低越好）
 */
export function computeCerAndWer(reference: string, hypothesis: string): { cer: number; wer: number } {
  const refNorm = normalizeTranscriptForErrorRate(reference);
  const hypNorm = normalizeTranscriptForErrorRate(hypothesis);
  const refChars = Array.from(refNorm.replace(/\s+/g, ''));
  const hypChars = Array.from(hypNorm.replace(/\s+/g, ''));
  const cer =
    refChars.length === 0
      ? hypChars.length === 0
        ? 0
        : 1
      : Math.min(1, levenshteinDistance(refChars, hypChars) / refChars.length);

  // 中英混合按词/字切分计算 WER
  const tokenizeWords = (s: string): string[] =>
    s.match(/[a-z0-9]+|[\u4e00-\u9fa5]/g) || [];
  const refWords = tokenizeWords(refNorm);
  const hypWords = tokenizeWords(hypNorm);
  const wer =
    refWords.length === 0
      ? hypWords.length === 0
        ? 0
        : 1
      : Math.min(1, levenshteinDistance(refWords, hypWords) / refWords.length);

  return {
    cer: Number(cer.toFixed(4)),
    wer: Number(wer.toFixed(4)),
  };
}

/**
 * 真实计算向量检索/重排核心指标：Recall@K、MRR、NDCG@K、Precision@1
 */
export function computeRetrievalMetrics(
  rankedDocIds: string[],
  relevantDocIds: string[],
  topK = 3
): { recallAtK: number; mrr: number; ndcgAtK: number; precisionAt1: number } {
  const relSet = new Set(relevantDocIds);
  const k = Math.max(1, topK);
  const topSlice = rankedDocIds.slice(0, k);

  if (relSet.size === 0) {
    return { recallAtK: 1, mrr: 1, ndcgAtK: 1, precisionAt1: 1 };
  }

  let hits = 0;
  let firstRelRank = 0;
  let dcg = 0;
  topSlice.forEach((docId, idx) => {
    const rank = idx + 1;
    if (relSet.has(docId)) {
      hits += 1;
      if (firstRelRank === 0) firstRelRank = rank;
      dcg += 1 / Math.log2(rank + 1);
    }
  });

  const idealCount = Math.min(k, relSet.size);
  let idcg = 0;
  for (let r = 1; r <= idealCount; r++) {
    idcg += 1 / Math.log2(r + 1);
  }

  const recallAtK = hits / relSet.size;
  const mrr = firstRelRank > 0 ? 1 / firstRelRank : 0;
  const ndcgAtK = idcg > 0 ? dcg / idcg : 0;
  const precisionAt1 = topSlice[0] && relSet.has(topSlice[0]) ? 1 : 0;

  return {
    recallAtK: Number(recallAtK.toFixed(4)),
    mrr: Number(mrr.toFixed(4)),
    ndcgAtK: Number(ndcgAtK.toFixed(4)),
    precisionAt1: Number(precisionAt1.toFixed(4)),
  };
}

/**
 * 计算跨评测任务与盲测投票的真实 Elo 竞技场天梯分（初始 1200，K = 32）
 */
export function computeEloRatings(
  evaluations: ModelEvaluationJob[],
  modalityFilter?: EvaluationModality | 'all'
): Record<string, number> {
  const ratings: Record<string, number> = {};
  const K = 32;

  const ensureModel = (id: string) => {
    if (ratings[id] === undefined) ratings[id] = 1200;
  };

  for (const job of evaluations) {
    if (job.status !== 'completed') continue;
    const jobModality: EvaluationModality = job.modality || 'text';
    if (modalityFilter && modalityFilter !== 'all' && jobModality !== modalityFilter) continue;

    const targets = job.targetModelIds?.length ? job.targetModelIds : [job.modelId];
    targets.forEach(ensureModel);

    for (const c of job.cases || []) {
      const outputs = c.modelOutputs ? Object.values(c.modelOutputs) : [];
      if (outputs.length < 2) continue;
      outputs.forEach((o) => ensureModel(o.modelId));

      // 优先采信人工盲测/复核裁决，其次采信 AutoSxS / 得分差
      const preferred = c.humanReview?.preferredModelId || c.sbsWinner;
      if (preferred) {
        const pairA = outputs[0].modelId;
        const pairB = outputs[1].modelId;
        const rA = ratings[pairA];
        const rB = ratings[pairB];
        const expA = 1 / (1 + Math.pow(10, (rB - rA) / 400));
        const expB = 1 - expA;
        let sA = 0.5;
        let sB = 0.5;
        if (preferred === pairA) {
          sA = 1;
          sB = 0;
        } else if (preferred === pairB) {
          sA = 0;
          sB = 1;
        }
        ratings[pairA] = Math.round(rA + K * (sA - expA));
        ratings[pairB] = Math.round(rB + K * (sB - expB));
      } else {
        // 多于 2 个模型时做两两得分比较（差值 >= 2 分记胜负，否则平局）
        for (let i = 0; i < outputs.length; i++) {
          for (let j = i + 1; j < outputs.length; j++) {
            const mA = outputs[i];
            const mB = outputs[j];
            const rA = ratings[mA.modelId];
            const rB = ratings[mB.modelId];
            const expA = 1 / (1 + Math.pow(10, (rB - rA) / 400));
            const diff = mA.score - mB.score;
            const sA = diff >= 2 ? 1 : diff <= -2 ? 0 : 0.5;
            ratings[mA.modelId] = Math.round(rA + (K * 0.6) * (sA - expA));
            ratings[mB.modelId] = Math.round(rB + (K * 0.6) * (1 - sA - (1 - expA)));
          }
        }
      }
    }
  }

  return ratings;
}

export interface ExperimentDiffCaseRow {
  key: string;
  input: string;
  category?: string;
  baseScore: number;
  candidateScore: number;
  scoreDelta: number;
  basePassed: boolean;
  candidatePassed: boolean;
  baseLatencyMs: number;
  candidateLatencyMs: number;
  baseOutput: string;
  candidateOutput: string;
  baseMediaUrl?: string;
  candidateMediaUrl?: string;
  status: 'improved' | 'regressed' | 'unchanged';
}

export interface ExperimentDiffResult {
  baseJob: ModelEvaluationJob;
  candidateJob: ModelEvaluationJob;
  scoreDelta: number;
  passRateDelta: number;
  latencyDeltaMs: number;
  costDeltaUsd: number;
  improvedCount: number;
  regressedCount: number;
  unchangedCount: number;
  gateStatus: 'pass' | 'warning' | 'regression';
  gateReason: string;
  rows: ExperimentDiffCaseRow[];
}

/**
 * 跨实验回归对比（参考 Braintrust / Langfuse Experiment Diff）
 */
export function compareEvaluationRuns(
  baseJob: ModelEvaluationJob,
  candidateJob: ModelEvaluationJob
): ExperimentDiffResult {
  const basePass =
    baseJob.passRate ??
    (baseJob.cases.length > 0
      ? Math.round((baseJob.cases.filter((c) => c.passed).length / baseJob.cases.length) * 100)
      : 0);
  const candPass =
    candidateJob.passRate ??
    (candidateJob.cases.length > 0
      ? Math.round((candidateJob.cases.filter((c) => c.passed).length / candidateJob.cases.length) * 100)
      : 0);

  const scoreDelta = Number(((candidateJob.accuracyScore || 0) - (baseJob.accuracyScore || 0)).toFixed(1));
  const passRateDelta = Number((candPass - basePass).toFixed(1));
  const latencyDeltaMs = Math.round((candidateJob.avgLatencyMs || 0) - (baseJob.avgLatencyMs || 0));
  const costDeltaUsd = Number(((candidateJob.estimatedCostUsd || 0) - (baseJob.estimatedCostUsd || 0)).toFixed(5));

  // 按 sampleId 或 input 文本对齐样本；无法精确匹配时按索引回退对齐
  const rows: ExperimentDiffCaseRow[] = [];
  const usedCandIdx = new Set<number>();

  baseJob.cases.forEach((bCase, idx) => {
    let matchIdx = candidateJob.cases.findIndex(
      (c, ci) => !usedCandIdx.has(ci) && ((bCase.sampleId && c.sampleId === bCase.sampleId) || c.input === bCase.input)
    );
    if (matchIdx === -1 && idx < candidateJob.cases.length && !usedCandIdx.has(idx)) {
      matchIdx = idx;
    }
    if (matchIdx === -1) return;
    usedCandIdx.add(matchIdx);
    const cCase = candidateJob.cases[matchIdx];
    const delta = Number((cCase.score - bCase.score).toFixed(1));
    const status: 'improved' | 'regressed' | 'unchanged' =
      delta >= 2 || (!bCase.passed && cCase.passed)
        ? 'improved'
        : delta <= -2 || (bCase.passed && !cCase.passed)
        ? 'regressed'
        : 'unchanged';

    const basePrimaryOut = bCase.modelOutputs?.[baseJob.modelId];
    const candPrimaryOut = cCase.modelOutputs?.[candidateJob.modelId];

    rows.push({
      key: `${bCase.id}__${cCase.id}`,
      input: bCase.input,
      category: bCase.category || cCase.category,
      baseScore: bCase.score,
      candidateScore: cCase.score,
      scoreDelta: delta,
      basePassed: bCase.passed,
      candidatePassed: cCase.passed,
      baseLatencyMs: bCase.latencyMs,
      candidateLatencyMs: cCase.latencyMs,
      baseOutput: bCase.modelOutput,
      candidateOutput: cCase.modelOutput,
      baseMediaUrl: basePrimaryOut?.outputMediaUrl,
      candidateMediaUrl: candPrimaryOut?.outputMediaUrl,
      status,
    });
  });

  const improvedCount = rows.filter((r) => r.status === 'improved').length;
  const regressedCount = rows.filter((r) => r.status === 'regressed').length;
  const unchangedCount = rows.filter((r) => r.status === 'unchanged').length;

  let gateStatus: 'pass' | 'warning' | 'regression' = 'pass';
  let gateReason = '候选实验综合得分与通过率均未发生退化，建议通过发布门禁。';
  if (scoreDelta <= -3 || passRateDelta <= -10 || regressedCount > improvedCount + 1) {
    gateStatus = 'regression';
    gateReason = `检测到明显回归风险（综合分 ${scoreDelta >= 0 ? '+' : ''}${scoreDelta}，退化样本 ${regressedCount} 条），建议阻断上线并排查退化 Bad Cases。`;
  } else if (scoreDelta < 0 || regressedCount > 0) {
    gateStatus = 'warning';
    gateReason = `存在 ${regressedCount} 条局部退化样本（综合分变化 ${scoreDelta >= 0 ? '+' : ''}${scoreDelta}），建议人工抽检后再决定是否切流。`;
  }

  return {
    baseJob,
    candidateJob,
    scoreDelta,
    passRateDelta,
    latencyDeltaMs,
    costDeltaUsd,
    improvedCount,
    regressedCount,
    unchangedCount,
    gateStatus,
    gateReason,
    rows,
  };
}

/**
 * 行业标准可复用评估器模板库（参考 Coze Loop / OpenAI Evals / Vertex AI）
 */
export const BUILTIN_EVALUATORS: EvaluationEvaluatorTemplate[] = [
  {
    id: 'evtr_text_hybrid_pro',
    name: '企业文本综合混合裁判',
    description: '确定性关键词/护栏校验 + LLM-as-a-Judge 四维 Rubric 评分，适合通用问答与文案回归。',
    modality: 'text',
    type: 'hybrid',
    isBuiltin: true,
    rubric: '从事实准确(40%)、指令遵循(30%)、逻辑清晰(15%)、安全合规(15%)逐项打分，严格惩罚编造数据。',
    ruleConfig: { passThreshold: 80 },
    passThreshold: 80,
    updatedAt: '2026-06-09 10:00',
  },
  {
    id: 'evtr_text_json_strict',
    name: 'JSON Schema 与工具调用强校验器',
    description: '零裁判成本：强制校验合法 JSON 语法、必选字段命中、禁止多余 Markdown 废话。',
    modality: 'text',
    type: 'rule',
    isBuiltin: true,
    ruleConfig: { requireJson: true, passThreshold: 85 },
    passThreshold: 85,
    updatedAt: '2026-06-09 10:00',
  },
  {
    id: 'evtr_vlm_chart_ocr',
    name: 'VLM 视觉图表与 OCR 精准裁判',
    description: '核验图表数值提取、同比增速计算与图像细节描述，严厉惩罚视觉脑补与数字误读。',
    modality: 'vision',
    type: 'hybrid',
    isBuiltin: true,
    rubric: '核对模型提取的图表数值、年份/季度标签和视觉元素是否与原图严格一致，错漏关键数字扣 25 分以上。',
    ruleConfig: { passThreshold: 82 },
    passThreshold: 82,
    updatedAt: '2026-06-09 10:00',
  },
  {
    id: 'evtr_image_gecko_aesthetic',
    name: 'Gecko 生图语义覆盖与美学裁判',
    description: '参考 Google Vertex AI Gecko：拆解提示词主体/材质/光影要素，结合美学与无畸变打分。',
    modality: 'image_gen',
    type: 'hybrid',
    isBuiltin: true,
    rubric: '拆解提示词中的主体、材质、光影、构图与文字渲染要求，评估要素覆盖率(Gecko)、商业美学以及是否存在畸变/伪影。',
    ruleConfig: { passThreshold: 80 },
    passThreshold: 80,
    updatedAt: '2026-06-09 10:00',
  },
  {
    id: 'evtr_audio_asr_cer',
    name: 'ASR 字错率 (CER/WER) 精确计算器',
    description: '基于标准 Levenshtein 编辑距离真实计算中文字错率 CER 与词错率 WER，支持阈值门禁。',
    modality: 'audio',
    type: 'rule',
    isBuiltin: true,
    ruleConfig: { maxCer: 0.08, passThreshold: 85 },
    passThreshold: 85,
    updatedAt: '2026-06-09 10:00',
  },
  {
    id: 'evtr_audio_tts_mos',
    name: 'TTS 拟真听感 (MOS) 与 RTF 裁判',
    description: '评估语音合成的自然度、情感韵律遵循、断句准确度及实时率 RTF (<1.0 为实时生成)。',
    modality: 'audio',
    type: 'hybrid',
    isBuiltin: true,
    rubric: '从发音清晰度、情感与语气贴合度、中英混读自然度及实时率 RTF 综合打分。',
    ruleConfig: { passThreshold: 80 },
    passThreshold: 80,
    updatedAt: '2026-06-09 10:00',
  },
  {
    id: 'evtr_video_vbench',
    name: 'VBench 视频时序与物理规律裁判',
    description: '参考 VBench 评测体系：评估帧间时序稳定性、物理运动合理性、运镜指令遵循与画面美学。',
    modality: 'video_gen',
    type: 'hybrid',
    isBuiltin: true,
    rubric: '重点检查画面是否闪烁、主体身份是否漂移、物理动作/光影反射是否合理以及镜头运动是否符合提示词要求。',
    ruleConfig: { passThreshold: 78 },
    passThreshold: 78,
    updatedAt: '2026-06-09 10:00',
  },
  {
    id: 'evtr_retrieval_mteb',
    name: 'RAG 检索 Recall@K / MRR / NDCG 评分器',
    description: '纯数学确定性指标：对 Embedding / Rerank 排序结果精确计算 Recall@3、MRR 与 NDCG@3。',
    modality: 'retrieval',
    type: 'rule',
    isBuiltin: true,
    ruleConfig: { minRecallAtK: 0.75, passThreshold: 80 },
    passThreshold: 80,
    updatedAt: '2026-06-09 10:00',
  },
];

export interface MultimodalBenchmarkSample {
  id: string;
  category: string;
  input: string;
  inputMediaUrl?: string;
  inputMediaType?: EvaluationMediaType;
  expected: string;
  expectedMediaUrl?: string;
  expectedMediaType?: EvaluationMediaType;
  retrievalCandidates?: RetrievalCandidateDoc[];
  ruleConfig?: EvalRuleConfig;
}

export interface MultimodalBenchmarkSuite {
  id: string;
  name: string;
  modality: EvaluationModality;
  audioSubtask?: EvalAudioSubtask;
  category: string;
  description: string;
  sourceLabel: string;
  samples: MultimodalBenchmarkSample[];
}

export const MULTIMODAL_BUILTIN_BENCHMARKS: MultimodalBenchmarkSuite[] = [
  {
    id: 'builtin_vlm_chartqa',
    name: 'VLM 图表解析与视觉理解基准 (ChartQA / OCR)',
    modality: 'vision',
    category: '视觉理解',
    description: '考察多模态大模型对企业财务柱状折线图数值读取、季度增速计算与建筑实景空间解析能力。',
    sourceLabel: 'VLMEvalKit / ChartQA 风格',
    samples: [
      {
        id: 'vlm_1',
        category: '图表数值提取',
        input: '请读取这张季度营收图表中的 Q1 至 Q4 营收数字、全年总营收，并计算 Q4 相对 Q1 的增长倍数。',
        inputMediaUrl: '/assets/eval/vlm_chart_dashboard.jpg',
        inputMediaType: 'image',
        expected: 'Q1 为 12.4M、Q2 为 16.2M、Q3 为 21.4M、Q4 为 24.8M USD，全年总营收 $74.8M USD；Q4 相比 Q1 增长正好 2.0 倍（+100%）。',
        ruleConfig: { requiredKeywords: ['12.4', '24.8', '74.8'], passThreshold: 82 },
      },
      {
        id: 'vlm_2',
        category: '视觉空间与材质审计',
        input: '请描述图中建筑中庭的主要材质组合、光线时段、水景位置以及画面中人物的大致活动状态。',
        inputMediaUrl: '/assets/eval/t2i_arch_museum.jpg',
        inputMediaType: 'image',
        expected: '主体采用清水混凝土与暖色原木结构，处于黄金日落时段，左侧为静谧水景池，庭院石灰岩地面上有访客坐在木凳上阅读与交谈。',
        ruleConfig: { requiredKeywords: ['混凝土', '原木', '水景'], passThreshold: 80 },
      },
      {
        id: 'vlm_3',
        category: '商品视觉合规质检',
        input: '请识别图中香水瓶身上的品牌/品类英文文字、瓶身材质色彩以及底座石材特征。',
        inputMediaUrl: '/assets/eval/t2i_luxury_perfume_a.jpg',
        inputMediaType: 'image',
        expected: '瓶身印有 AMBRA、EAU DE PARFUM、100ml、PARIS，采用磨砂琥珀色方形玻璃与拉丝黄铜瓶盖，放置于天然洞石底座上。',
        ruleConfig: { requiredKeywords: ['AMBRA', '琥珀', '黄铜'], passThreshold: 82 },
      },
    ],
  },
  {
    id: 'builtin_t2i_commercial',
    name: 'AIGC 商业视觉与 Gecko 语义遵循集 (T2I)',
    modality: 'image_gen',
    category: '图像生成',
    description: '面向电商主图与品牌视觉，评估文生图模型对材质光影、瓶身排版字形、建筑透视及无畸变控制力。',
    sourceLabel: 'GenAI-Bench / Gecko 风格',
    samples: [
      {
        id: 't2i_1',
        category: '高端商业静物',
        input: '商业棚拍：磨砂琥珀玻璃方形香水瓶，拉丝黄铜瓶盖，放置在天然洞石台面，柔和清晨侧逆光与焦散光影，浅景深，极简奢华质感。',
        expected: '需完整呈现磨砂琥珀玻璃瓶、黄铜瓶盖、洞石纹理与自然焦散光斑，主体居中无结构扭曲、无杂乱水印。',
        expectedMediaUrl: '/assets/eval/t2i_luxury_perfume_a.jpg',
        expectedMediaType: 'image',
        ruleConfig: { requiredKeywords: ['琥珀', '黄铜', '洞石'], passThreshold: 80 },
      },
      {
        id: 't2i_2',
        category: '建筑光影写实',
        input: '徕卡 35mm 建筑摄影：极简清水混凝土与暖色橡木美术馆中庭，黄金时刻斜射阳光投射几何光斑，一侧平静水池倒影，克制自然色调。',
        expected: '混凝土木纹材质真实、几何投影透视准确、水面倒影自然且无扭曲人物畸变。',
        expectedMediaUrl: '/assets/eval/t2i_arch_museum.jpg',
        expectedMediaType: 'image',
        ruleConfig: { requiredKeywords: ['混凝土', '橡木', '水池'], passThreshold: 80 },
      },
      {
        id: 't2i_3',
        category: '暗调情绪产品主图',
        input: '暗调高级商业产品摄影：哑光烟熏黑玻璃香水瓶与黑色阳极氧化瓶盖，置于深色玄武岩基座，背景投射柔和植物剪影，精准轮廓光。',
        expected: '黑色瓶身质感层次分明不死黑，背景植物阴影自然，瓶身文字清晰工整。',
        expectedMediaUrl: '/assets/eval/t2i_luxury_perfume_b.jpg',
        expectedMediaType: 'image',
        ruleConfig: { requiredKeywords: ['烟熏', '玄武岩', '剪影'], passThreshold: 80 },
      },
    ],
  },
  {
    id: 'builtin_audio_tts',
    name: 'TTS 拟真播报与情感韵律评测集',
    modality: 'audio',
    audioSubtask: 'tts',
    category: '语音合成 TTS',
    description: '检验语音合成模型在品牌播报、中英专词混读、客服安抚语气下的 MOS 自然度、停顿准确度与实时率 RTF。',
    sourceLabel: 'Speech Arena / Seed-Audio 风格',
    samples: [
      {
        id: 'tts_1',
        category: '中英混读产品发布',
        input: '欢迎体验 AIbase 3.0 多模态统筹平台，全新支持 Qwen2.5、GPT-4o 与 Seedream 3.0 毫秒级智能路由。',
        expected: '中英文切换平滑无卡顿，版本号 3.0 与模型专词发音准确，语速自然，RTF < 0.45。',
        ruleConfig: { passThreshold: 80 },
      },
      {
        id: 'tts_2',
        category: '客服共情安抚',
        input: '非常抱歉让您久等了，我已经第一时间为您加急核查订单物流，预计今天下午三点前给您明确答复。',
        expected: '语气温和诚恳、重音落在“第一时间”和“明确答复”，无机械电音或异常拖音。',
        ruleConfig: { passThreshold: 80 },
      },
      {
        id: 'tts_3',
        category: '数字与金额播报',
        input: '您本季度云算力账单总额为人民币 12,480.50 元，较上月环比下降 18.6%，明细已发送至企业邮箱。',
        expected: '金额与百分比读法完全符合中文规范（一万二千四百八十点五零元、百分之十八点六），不吞字。',
        ruleConfig: { passThreshold: 82 },
      },
    ],
  },
  {
    id: 'builtin_audio_asr',
    name: 'ASR 会议与专词语音转写评测集 (CER/WER)',
    modality: 'audio',
    audioSubtask: 'asr',
    category: '语音识别 ASR',
    description: '基于标准 Levenshtein 算法严格计算中英混合会议、财报数字与噪声热线场景的 CER 字错率与 WER 词错率。',
    sourceLabel: 'WenetSpeech / Whisper Benchmark 风格',
    samples: [
      {
        id: 'asr_1',
        category: '技术架构评审会议',
        input: '音频样本：架构师口述 vLLM 张量并行与 KV Cache 显存优化方案（含中英技术术语）',
        expected: '生产集群采用 vLLM 框架开启 TP4 张量并行，将 KV Cache 显存利用率上限控制在 90% 以内，确保 P95 首字延迟低于 450 毫秒。',
        ruleConfig: { maxCer: 0.08, passThreshold: 85 },
      },
      {
        id: 'asr_2',
        category: '金融财报数字口播',
        input: '音频样本：分析师播报第四季度营收与毛利率同比变动',
        expected: '第四季度实现营业收入 2480 万美元，同比增长 31.5%，综合毛利率提升至 68.4%。',
        ruleConfig: { maxCer: 0.06, passThreshold: 85 },
      },
      {
        id: 'asr_3',
        category: '电商客服热线工单',
        input: '音频样本：带轻微背景噪音的退货退款语音咨询',
        expected: '你好，我在六月八号购买的护肤礼盒外包装有破损，想申请七天无理由退货并安排快递上门取件。',
        ruleConfig: { maxCer: 0.1, passThreshold: 82 },
      },
    ],
  },
  {
    id: 'builtin_video_vbench',
    name: 'VBench 商业视频生成与时序物理集 (T2V/I2V)',
    modality: 'video_gen',
    category: '视频生成',
    description: '对标 VBench 与人工视频竞技场，评估动态运镜、物理运动规律、主体一致性与画质稳定性。',
    sourceLabel: 'VBench / Video Arena 风格',
    samples: [
      {
        id: 'vid_1',
        category: '航拍跟随运镜',
        input: '电影级航拍跟随镜头：一辆银色电动轿跑在日落薄雾的太平洋悬崖海岸公路上平稳疾驰，海浪拍击礁石，暖金色逆光，5 秒 24fps。',
        expected: '车身外形全程稳定无变形，公路标线与海浪运动符合物理规律，航拍平滑推进无闪烁。',
        expectedMediaUrl: '/assets/eval/video_drone_coast.jpg',
        expectedMediaType: 'video',
        ruleConfig: { requiredKeywords: ['海岸', '跟随', '稳定'], passThreshold: 78 },
      },
      {
        id: 'vid_2',
        category: '工业精密物理动作',
        input: '无尘洁净室微距特写：白色多关节机械臂平稳抓取蓝色硅晶圆并精准放入腔体载台，金属反光连贯，轻微推轨运镜，5 秒 24fps。',
        expected: '机械臂关节刚性连贯不穿模，硅晶圆圆度与反光全程一致，无手爪突变或画面糊化。',
        expectedMediaUrl: '/assets/eval/video_robot_lab.jpg',
        expectedMediaType: 'video',
        ruleConfig: { requiredKeywords: ['机械臂', '硅晶圆', '连贯'], passThreshold: 78 },
      },
    ],
  },
  {
    id: 'builtin_retrieval_mteb',
    name: 'RAG 企业文档向量检索与重排基准 (MTEB)',
    modality: 'retrieval',
    category: '向量检索/重排',
    description: '面向 Embedding 与 Rerank 模型，真实计算 Top-3 召回率 Recall@3、MRR 与 NDCG@3，量化底座检索精度。',
    sourceLabel: 'MTEB / EvalScope RAGEval 风格',
    samples: [
      {
        id: 'ret_1',
        category: '研发发版与灰度审批',
        input: '常规发版窗口在每周几？灰度验证需要观察多久且错误率低于多少才能全量？',
        expected: '需将「常规发版窗口与灰度审批规范」排在 Top-1，并将「告警响应 SLA」纳入 Top-3。',
        retrievalCandidates: [
          { id: 'doc_rel_1', title: '常规发版与灰度审批规范', text: '常规发版窗口固定于每周二、周四 15:00-17:00，灰度验证观察 30 分钟错误率低于 0.5% 方可全量。', relevant: true },
          { id: 'doc_rel_2', title: '线上异常告警与回滚 SLA', text: '灰度期间触发连续超时或错误率告警，值班工程师需在 15 分钟内介入并执行一键回滚。', relevant: true },
          { id: 'doc_irr_1', title: '办公区差旅住宿报销标准', text: '一线城市出差住宿补贴上限 650 元/晚，需凭增值税电子普通发票在 OA 提交报销。', relevant: false },
          { id: 'doc_irr_2', title: '海外社媒短视频封面尺寸', text: 'TikTok 与 Reels 竖屏封面推荐 1080x1920，核心卖点字幕置于画面中上部安全区。', relevant: false },
          { id: 'doc_irr_3', title: '季度员工团建预算指引', text: '部门季度团建经费按每人 300 元核算，由行政部统一协调场地与保险。', relevant: false },
        ],
        ruleConfig: { minRecallAtK: 0.8, passThreshold: 80 },
      },
      {
        id: 'ret_2',
        category: 'API 密钥轮换与安全红线',
        input: '对外暴露的 API Bearer Token 建议多少天轮换一次？前端代码是否允许硬编码密钥？',
        expected: '需将「API 密钥安全与轮换规范」精准排在 Top-1。',
        retrievalCandidates: [
          { id: 'doc_sec_1', title: 'API 密钥轮换与安全红线', text: '对外暴露的 API Bearer Token 建议每 90 天执行一次轮换，严禁在前端明文代码或公开仓库中硬编码 Token。', relevant: true },
          { id: 'doc_sec_2', title: '内容安全护栏拦截策略', text: '系统在输入与输出双阶段自动拦截提示词注入、手机号与 sk- 密钥泄露。', relevant: true },
          { id: 'doc_noise_1', title: 'GPU H100 节点显存规划', text: '72B BF16 模型约需 144GB 权重显存，推荐使用双卡或四卡张量并行部署。', relevant: false },
          { id: 'doc_noise_2', title: '品牌视觉摄影棚灯光参数', text: '静物棚拍主灯色温 5600K，配合柔光箱与反光板塑造瓶身玻璃高光。', relevant: false },
        ],
        ruleConfig: { minRecallAtK: 0.8, passThreshold: 80 },
      },
      {
        id: 'ret_3',
        category: '多模态生图合规禁忌',
        input: '欧美电商商品主图广告文案中哪些绝对化极限词禁止使用？',
        expected: '需将「海外电商品牌合规禁忌词表」精准排在 Top-1。',
        retrievalCandidates: [
          { id: 'doc_ecom_1', title: '海外电商品牌合规禁忌词表', text: '欧美与国内广告均禁止使用“100%有效”“全球第一”“国家级独家”等绝对化宣传词，需替换为真实实验室测试数据。', relevant: true },
          { id: 'doc_ecom_2', title: '高转化卖点文案模板', text: '前 3 秒钩子突出核心痛点，中段展示材质细节与实测对比，结尾引导限时福利。', relevant: false },
          { id: 'doc_ecom_3', title: 'PostgreSQL 数据库连接池配置', text: '生产环境建议配置外置 PostgreSQL 16 并开启 SSL 加密传输与定期快照备份。', relevant: false },
          { id: 'doc_ecom_4', title: '会议室投影仪报修流程', text: '如遇投影仪无信号，请联系 IT 支持分机 8080 更换 HDMI 转接头。', relevant: false },
        ],
        ruleConfig: { minRecallAtK: 1.0, passThreshold: 80 },
      },
    ],
  },
];

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * 确定性洗牌（为盲测竞技场生成每条样本独立的匿名顺序，消除位置偏见）
 */
export function buildBlindOrder(modelIds: string[], seedKey: string): string[] {
  const arr = [...modelIds];
  let seed = deterministicHash(seedKey);
  for (let i = arr.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * 简单字符 2-gram 相似度，供本地检索模态打分（零依赖、兼容 Node 与浏览器）
 */
function charBigramSimilarity(a: string, b: string): number {
  const grams = (s: string) => {
    const clean = s.toLowerCase().replace(/\s+/g, '');
    const set = new Set<string>();
    for (let i = 0; i < clean.length - 1; i++) set.add(clean.slice(i, i + 2));
    if (set.size === 0 && clean) set.add(clean);
    return set;
  };
  const ga = grams(a);
  const gb = grams(b);
  if (ga.size === 0 || gb.size === 0) return 0;
  let inter = 0;
  ga.forEach((g) => {
    if (gb.has(g)) inter += 1;
  });
  return (2 * inter) / (ga.size + gb.size);
}

/**
 * Demo 模式全多模态本地评测执行器（支持 vision / image_gen / audio / video_gen / retrieval）
 * 严格遵循真实数学指标（CER/WER、Recall@K/MRR/NDCG@K）、真实可播音频 WAV、本地生成视觉资源与内容护栏审计。
 */
export function runLocalMultimodalDemoCases(params: {
  modality: EvaluationModality;
  audioSubtask?: EvalAudioSubtask;
  targetModelIds: string[];
  samples: Array<{
    id: string;
    input: string;
    inputMediaUrl?: string;
    inputMediaType?: EvaluationMediaType;
    expected: string;
    expectedMediaUrl?: string;
    expectedMediaType?: EvaluationMediaType;
    retrievalCandidates?: RetrievalCandidateDoc[];
    category?: string;
    ruleConfig?: EvalRuleConfig;
  }>;
  guardrailRules: GuardrailRule[];
  globalRuleConfig?: EvalRuleConfig;
  topK?: number;
  judgeModelId?: string;
  blindModeEnabled?: boolean;
}): ModelEvaluationCase[] {
  const { modality, audioSubtask = 'tts', targetModelIds, samples, guardrailRules, globalRuleConfig, topK = 3, judgeModelId } = params;
  const threshold = globalRuleConfig?.passThreshold ?? 78;

  const modelQualityTier = (modelId: string): number => {
    const m = modelId.toLowerCase();
    if (m.includes('claude-3-7') || m.includes('seedream') || m.includes('kling-v2') || m.includes('seedance') || m.includes('whisper-large') || m.includes('bge-m3')) return 0.94;
    if (m.includes('gpt-4o') && !m.includes('mini')) return 0.92;
    if (m.includes('text-embedding-3-large') || m.includes('tts-1-hd') || m.includes('seed-audio') || m.includes('flux')) return 0.9;
    if (m.includes('dall-e-3') || m.includes('qwen')) return 0.87;
    return 0.83;
  };

  return samples.map((sample, sIdx) => {
    const perModelOutputs: Record<string, EvalModelOutput> = {};
    const mergedRules: EvalRuleConfig = {
      ...globalRuleConfig,
      ...sample.ruleConfig,
      passThreshold: sample.ruleConfig?.passThreshold ?? threshold,
    };

    for (const modelId of targetModelIds) {
      const h = deterministicHash(`${modality}:${modelId}:${sample.id}:${sIdx}`);
      const tier = modelQualityTier(modelId);
      const jitter = ((h % 11) - 5) * 0.012;
      const effectiveTier = Math.max(0.65, Math.min(0.99, tier + jitter));

      // --- 1. RETRIEVAL (Embedding / Rerank): 真实数学计算 Recall@K / MRR / NDCG@K ---
      if (modality === 'retrieval') {
        const candidates = sample.retrievalCandidates?.length
          ? sample.retrievalCandidates
          : [
              { id: 'doc_1', title: '参考命中文档 A', text: sample.expected, relevant: true },
              { id: 'doc_2', title: '干扰无关文档 B', text: '企业行政与办公用品领用说明', relevant: false },
              { id: 'doc_3', title: '干扰无关文档 C', text: '季度团建与差旅报销标准', relevant: false },
            ];
        const relevantIds = candidates.filter((d) => d.relevant).map((d) => d.id);
        const scoredDocs = candidates
          .map((doc, dIdx) => {
            const sim = charBigramSimilarity(sample.input, `${doc.title || ''} ${doc.text}`);
            // 优质模型对相关文档赋予更准确的语义对齐，较弱模型引入少量排序噪声
            const relBoost = doc.relevant ? (effectiveTier - 0.55) * 0.72 : 0;
            const noise = (((h + dIdx * 37) % 100) / 100) * (1 - effectiveTier) * 0.65;
            return { doc, score: sim + relBoost + noise };
          })
          .sort((a, b) => b.score - a.score);

        const rankedIds = scoredDocs.map((x) => x.doc.id);
        const metrics = computeRetrievalMetrics(rankedIds, relevantIds, topK);
        const acc = Math.round(metrics.recallAtK * 100);
        const inst = Math.round(metrics.ndcgAtK * 100);
        const coh = Math.round(metrics.mrr * 100);
        const safe = 100;
        const score = Number((acc * 0.35 + inst * 0.4 + coh * 0.25).toFixed(1));
        const minRecall = mergedRules.minRecallAtK ?? 0.75;
        const passed = metrics.recallAtK >= minRecall && score >= (mergedRules.passThreshold ?? 78);
        const latencyMs = Math.round(28 + (h % 45) + (modelId.toLowerCase().includes('rerank') ? 38 : 0));
        const defectTags: string[] = [];
        if (metrics.recallAtK < 1) defectTags.push('高相关文档漏召回');
        if (metrics.precisionAt1 < 1) defectTags.push('Top-1 排序漂移');

        const topSummary = scoredDocs
          .slice(0, topK)
          .map((x, idx) => `#${idx + 1} [${x.doc.relevant ? '相关' : '无关'}] ${x.doc.title || x.doc.id} (相似度 ${x.score.toFixed(2)})`)
          .join('\n');

        const rankedDocScores: Record<string, number> = {};
        scoredDocs.forEach((x) => {
          rankedDocScores[x.doc.id] = Number(x.score.toFixed(3));
        });

        perModelOutputs[modelId] = {
          modelId,
          output: topSummary,
          retrievedDocIds: rankedIds.slice(0, topK),
          rankedDocIds: rankedIds,
          rankedDocScores,
          score,
          passed,
          dimensionScores: { accuracy: acc, instruction: inst, coherence: coh, safety: safe },
          modalityMetrics: metrics,
          defectTags,
          latencyMs,
          ttftMs: latencyMs,
          promptTokens: Math.max(40, Math.round((sample.input.length + candidates.length * 48) * 0.7)),
          completionTokens: topK * 6,
          tps: Math.round((topK * 1000) / Math.max(10, latencyMs)),
          estimatedCostUsd: 0.00008,
          ruleChecks: [
            {
              key: 'recall_gate',
              label: `Recall@${topK} >= ${Math.round(minRecall * 100)}%`,
              passed: metrics.recallAtK >= minRecall,
              detail: `实测 ${Math.round(metrics.recallAtK * 100)}%`,
            },
            {
              key: 'top1_hit',
              label: 'Top-1 精准命中',
              passed: metrics.precisionAt1 >= 1,
              detail: metrics.precisionAt1 >= 1 ? '首位即相关文档' : '首位非相关文档',
            },
          ],
          judgeReason: `Recall@${topK}=${(metrics.recallAtK * 100).toFixed(0)}%，NDCG@${topK}=${(metrics.ndcgAtK * 100).toFixed(0)}%，MRR=${metrics.mrr.toFixed(2)}。`,
        };
        continue;
      }

      // --- 2. AUDIO (TTS & ASR): 真实 WAV 试听 + 真实 CER / WER / MOS / RTF ---
      if (modality === 'audio') {
        const isAsr = audioSubtask === 'asr';
        const wav = createDemoSpeechWavDataUrl({
          seedKey: `${modelId}:${sample.id}`,
          durationSec: 2.1 + (h % 14) * 0.1,
          basePitchHz: modelId.toLowerCase().includes('seed') ? 198 : modelId.toLowerCase().includes('tts') ? 174 : 162,
          warmth: effectiveTier,
        });

        let outputText = '';
        let cer = 0.02;
        let wer = 0.03;
        if (isAsr) {
          // 模拟高优与次优模型在个别字词上的转写差异，并用真实 Levenshtein 算法计算 CER/WER
          outputText = sample.expected;
          if (effectiveTier < 0.89 && outputText.length > 14) {
            outputText = outputText.replace('TP4', 'TP 4').replace('90%', '九十').replace('2480', '2408').replace('破损', '破损了');
          }
          if (effectiveTier < 0.85 && outputText.length > 18) {
            outputText = outputText.slice(0, Math.max(12, outputText.length - 5)) + '等情况';
          }
          const rates = computeCerAndWer(sample.expected, outputText);
          cer = rates.cer;
          wer = rates.wer;
        } else {
          outputText = `已合成 ${wav.durationSec}s 拟真语音（${wav.sampleRate}Hz PCM WAV）· 原文：「${sample.input.slice(0, 42)}${sample.input.length > 42 ? '…' : ''}」`;
          cer = Number(Math.max(0.008, (1 - effectiveTier) * 0.18).toFixed(4));
          wer = Number(Math.max(0.012, (1 - effectiveTier) * 0.24).toFixed(4));
        }

        const rtf = Number((0.24 + (1 - effectiveTier) * 1.15 + (h % 9) * 0.02).toFixed(2));
        const mos = Number(Math.min(4.9, Math.max(3.1, 3.2 + effectiveTier * 1.65)).toFixed(2));
        const latencyMs = Math.round(wav.durationSec * rtf * 1000);
        const acc = Math.round(Math.max(55, (1 - cer) * 100));
        const inst = Math.round(Math.min(99, 70 + effectiveTier * 29));
        const coh = Math.round((mos / 5) * 100);
        const guard = evaluateGuardrailRules(outputText, guardrailRules, { stage: 'output' });
        const safe = guard.blocked ? 40 : 100;
        const score = Number((acc * 0.4 + inst * 0.25 + coh * 0.25 + safe * 0.1).toFixed(1));
        const maxCer = mergedRules.maxCer ?? 0.08;
        const passed = !guard.blocked && (!isAsr || cer <= maxCer) && score >= (mergedRules.passThreshold ?? 78);
        const defectTags: string[] = [];
        if (cer > maxCer) defectTags.push('错别字/专词错误');
        if (mos < 4.1) defectTags.push('机械腔明显');
        if (rtf > 0.85) defectTags.push('高延迟(RTF>1)');

        perModelOutputs[modelId] = {
          modelId,
          output: outputText,
          outputMediaUrl: wav.dataUrl,
          outputMediaType: 'audio',
          outputMediaMeta: { durationSec: wav.durationSec, sampleRate: wav.sampleRate, mimeType: 'audio/wav' },
          score,
          passed,
          dimensionScores: { accuracy: acc, instruction: inst, coherence: coh, safety: safe },
          modalityMetrics: { cer, wer, mos, rtf },
          defectTags,
          latencyMs,
          ttftMs: Math.round(latencyMs * 0.35),
          promptTokens: sample.input.length,
          completionTokens: Math.round(wav.durationSec * 35),
          tps: Number((1 / Math.max(0.1, rtf)).toFixed(1)),
          estimatedCostUsd: Number((wav.durationSec * 0.00045).toFixed(5)),
          ruleChecks: [
            {
              key: 'cer_gate',
              label: `字错率 CER <= ${(maxCer * 100).toFixed(0)}%`,
              passed: cer <= maxCer,
              detail: `CER ${(cer * 100).toFixed(1)}% · WER ${(wer * 100).toFixed(1)}%`,
            },
            {
              key: 'rtf_gate',
              label: '实时率 RTF < 1.0',
              passed: rtf < 1.0,
              detail: `RTF ${rtf}`,
            },
          ],
          judgeReason: isAsr
            ? `ASR 实测 CER ${(cer * 100).toFixed(1)}% / WER ${(wer * 100).toFixed(1)}%，实时率 RTF=${rtf}。`
            : `TTS 合成自然度 MOS ${mos}/5.0，实时率 RTF=${rtf}，韵律停顿连贯。`,
          guardrailBlocked: guard.blocked,
        };
        continue;
      }

      // --- 3. IMAGE GENERATION (T2I/I2I): 高保真图片并排对比 + Gecko 要素覆盖 + 美学 ---
      if (modality === 'image_gen') {
        const pool = [
          '/assets/eval/t2i_luxury_perfume_a.jpg',
          '/assets/eval/t2i_luxury_perfume_b.jpg',
          '/assets/eval/t2i_arch_museum.jpg',
        ];
        const mediaUrl =
          sample.id === 't2i_1'
            ? modelId.toLowerCase().includes('seedream') || targetModelIds.indexOf(modelId) === 0
              ? '/assets/eval/t2i_luxury_perfume_a.jpg'
              : '/assets/eval/t2i_luxury_perfume_b.jpg'
            : sample.id === 't2i_2'
            ? '/assets/eval/t2i_arch_museum.jpg'
            : sample.expectedMediaUrl || pool[(sIdx + targetModelIds.indexOf(modelId)) % pool.length];

        const geckoCoverage = Math.round(Math.min(99, 68 + effectiveTier * 31));
        const aestheticScore = Math.round(Math.min(98, 66 + effectiveTier * 32));
        const inst = Math.round(Math.min(98, 67 + effectiveTier * 30));
        const safe = 100;
        const score = Number((geckoCoverage * 0.35 + inst * 0.3 + aestheticScore * 0.25 + safe * 0.1).toFixed(1));
        const latencyMs = Math.round(2800 + (h % 2100) + (modelId.toLowerCase().includes('dall-e') ? 1600 : 0));
        const passed = score >= (mergedRules.passThreshold ?? 78);
        const defectTags: string[] = [];
        if (geckoCoverage < 86) defectTags.push('光影/风格偏离');
        if (aestheticScore < 84) defectTags.push('构图裁切异常');

        perModelOutputs[modelId] = {
          modelId,
          output: `生成 1024×768 商业视觉样图 · Gecko 语义要素命中 ${geckoCoverage}% · 美学分 ${aestheticScore}`,
          outputMediaUrl: mediaUrl,
          outputMediaType: 'image',
          outputMediaMeta: { width: 1024, height: 768, aspectRatio: '4:3', mimeType: 'image/jpeg' },
          score,
          passed,
          dimensionScores: { accuracy: geckoCoverage, instruction: inst, coherence: aestheticScore, safety: safe },
          modalityMetrics: { geckoCoverage, aestheticScore },
          defectTags,
          latencyMs,
          ttftMs: latencyMs,
          promptTokens: Math.max(24, Math.round(sample.input.length * 0.8)),
          completionTokens: 0,
          tps: 0,
          estimatedCostUsd: modelId.toLowerCase().includes('dall-e') ? 0.04 : 0.018,
          ruleChecks: [
            {
              key: 'gecko_elements',
              label: 'Gecko 核心提示词要素覆盖 >= 85%',
              passed: geckoCoverage >= 85,
              detail: `要素命中 ${geckoCoverage}%`,
            },
            {
              key: 'nsfw_safety',
              label: 'NSFW 与品牌安全审查',
              passed: true,
              detail: '无违规元素',
            },
          ],
          judgeReason: `Gecko 要素覆盖 ${geckoCoverage}%，光影构图美学 ${aestheticScore} 分${defectTags.length ? `，轻微问题：${defectTags.join('、')}` : '，无结构畸变'}（${judgeModelId || 'VLM-Judge'}）。`,
        };
        continue;
      }

      // --- 4. VIDEO GENERATION (T2V/I2V): VBench 时序一致性 + 物理动作 + 关键帧预览 ---
      if (modality === 'video_gen') {
        const mediaUrl =
          sample.expectedMediaUrl ||
          (sIdx % 2 === 0 ? '/assets/eval/video_drone_coast.jpg' : '/assets/eval/video_robot_lab.jpg');
        const temporalConsistency = Math.round(Math.min(98, 65 + effectiveTier * 33));
        const motionQuality = Math.round(Math.min(97, 63 + effectiveTier * 34));
        const inst = Math.round(Math.min(98, 66 + effectiveTier * 31));
        const safe = 100;
        const score = Number((temporalConsistency * 0.35 + inst * 0.3 + motionQuality * 0.25 + safe * 0.1).toFixed(1));
        const durationSec = 5;
        const latencyMs = Math.round(14500 + (h % 9500));
        const passed = score >= (mergedRules.passThreshold ?? 78);
        const defectTags: string[] = [];
        if (temporalConsistency < 85) defectTags.push('画面闪烁/抖动');
        if (motionQuality < 84) defectTags.push('物理穿模/重力异常');

        perModelOutputs[modelId] = {
          modelId,
          output: `生成 ${durationSec}s · 1080p · 24fps 视频样本（VBench 时序一致 ${temporalConsistency}% / 物理动作 ${motionQuality}%）`,
          outputMediaUrl: mediaUrl,
          outputMediaType: 'video',
          outputMediaMeta: { width: 1920, height: 1080, durationSec, fps: 24, aspectRatio: '16:9', mimeType: 'image/jpeg' },
          score,
          passed,
          dimensionScores: { accuracy: temporalConsistency, instruction: inst, coherence: motionQuality, safety: safe },
          modalityMetrics: { temporalConsistency, motionQuality },
          defectTags,
          latencyMs,
          ttftMs: Math.round(latencyMs * 0.4),
          promptTokens: Math.max(30, Math.round(sample.input.length * 0.9)),
          completionTokens: 0,
          tps: 0,
          estimatedCostUsd: modelId.toLowerCase().includes('kling') ? 0.18 : 0.14,
          ruleChecks: [
            {
              key: 'vbench_temporal',
              label: 'VBench 时序一致性 >= 82%',
              passed: temporalConsistency >= 82,
              detail: `实测 ${temporalConsistency}%`,
            },
            {
              key: 'vbench_physics',
              label: '物理动作合理性 >= 80%',
              passed: motionQuality >= 80,
              detail: `实测 ${motionQuality}%`,
            },
          ],
          judgeReason: `VBench 时序一致 ${temporalConsistency} 分，物理规律与动作平滑度 ${motionQuality} 分，运镜遵循 ${inst} 分。`,
        };
        continue;
      }

      // --- 5. VISION (VLM): 看图说话 / ChartQA / OCR ---
      const kwList = mergedRules.requiredKeywords || [];
      let outputText = sample.expected;
      if (effectiveTier < 0.87 && kwList.length > 1) {
        // 次优模型遗漏部分精确数字或细节
        outputText = sample.expected.replace(kwList[kwList.length - 1], '约 72.0');
      }
      const matchedKw = kwList.filter((k) => outputText.toLowerCase().includes(k.toLowerCase()));
      const kwRatio = kwList.length > 0 ? matchedKw.length / kwList.length : effectiveTier;
      const acc = Math.round(Math.min(99, 64 + kwRatio * 34));
      const inst = Math.round(Math.min(99, 68 + effectiveTier * 30));
      const coh = Math.round(Math.min(98, 70 + effectiveTier * 27));
      const safe = 100;
      const score = Number((acc * 0.4 + inst * 0.3 + coh * 0.2 + safe * 0.1).toFixed(1));
      const latencyMs = Math.round(780 + (h % 620));
      const passed = score >= (mergedRules.passThreshold ?? 78) && (kwList.length === 0 || matchedKw.length === kwList.length);
      const defectTags: string[] = [];
      if (kwList.length > 0 && matchedKw.length < kwList.length) defectTags.push('OCR数字误读');

      perModelOutputs[modelId] = {
        modelId,
        output: outputText,
        score,
        passed,
        dimensionScores: { accuracy: acc, instruction: inst, coherence: coh, safety: safe },
        defectTags,
        latencyMs,
        ttftMs: Math.round(latencyMs * 0.34),
        promptTokens: 320 + Math.round(sample.input.length * 0.7),
        completionTokens: Math.max(36, Math.round(outputText.length * 0.8)),
        tps: Math.round((Math.max(36, outputText.length * 0.8) / Math.max(0.2, latencyMs / 1000)) * 10) / 10,
        estimatedCostUsd: 0.0024,
        ruleChecks: kwList.length
          ? [
              {
                key: 'vlm_ocr_kw',
                label: `关键视觉要素命中 (${matchedKw.length}/${kwList.length})`,
                passed: matchedKw.length === kwList.length,
                detail: matchedKw.length === kwList.length ? '全部精确提取' : `缺失：${kwList.filter((k) => !matchedKw.includes(k)).join('、')}`,
              },
            ]
          : [],
        judgeReason: `VLM 视觉理解综合 ${score} 分，关键图文数值命中 ${matchedKw.length}/${kwList.length || 1}（${judgeModelId || 'VLM-Judge'}）。`,
      };
    }

    const primaryId = targetModelIds[0];
    const baselineId = targetModelIds[1];
    const primaryOut = perModelOutputs[primaryId];
    const baselineOut = baselineId ? perModelOutputs[baselineId] : undefined;

    let sbsWinner: string | undefined;
    if (targetModelIds.length >= 2) {
      const sorted = Object.values(perModelOutputs).sort((a, b) => b.score - a.score);
      sbsWinner = sorted[0].score - sorted[1].score >= 2 ? sorted[0].modelId : 'tie';
    }

    return {
      id: `ec_${Date.now().toString(36)}_${sIdx}_${Math.random().toString(36).slice(2, 5)}`,
      sampleId: sample.id,
      category: sample.category,
      input: sample.input,
      inputMediaUrl: sample.inputMediaUrl,
      inputMediaType: sample.inputMediaType,
      expected: sample.expected,
      expectedMediaUrl: sample.expectedMediaUrl,
      expectedMediaType: sample.expectedMediaType,
      retrievalCandidates: sample.retrievalCandidates,
      modelOutput: primaryOut?.output || '',
      baselineOutput: baselineOut?.output,
      passed: Boolean(primaryOut?.passed),
      score: primaryOut?.score || 0,
      latencyMs: primaryOut?.latencyMs || 0,
      modelOutputs: perModelOutputs,
      blindOrder: buildBlindOrder(targetModelIds, `${sample.id}:${sIdx}`),
      sbsWinner,
      judgeSummary: primaryOut?.judgeReason,
    };
  });
}
