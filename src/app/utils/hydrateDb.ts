import {
  GuardrailCategory,
  GuardrailMatchType,
  GuardrailRule,
  KnowledgeBase,
  PlatformDatabase,
} from '../types/platform';
import { splitDocumentIntoChunks } from './ragChunker';

function hydrateKnowledgeBases(kbs: KnowledgeBase[]): KnowledgeBase[] {
  return kbs.map((kb) => {
    const chunkSize = kb.chunkSize || 500;
    const chunkOverlap = kb.chunkOverlap ?? 50;
    const delimiter = kb.delimiter || '\\n\\n';
    return {
      ...kb,
      chunkSize,
      chunkOverlap,
      delimiter,
      indexMode: kb.indexMode || 'high_quality',
      retrievalMode: kb.retrievalMode || 'hybrid',
      hybridAlpha: kb.hybridAlpha ?? 0.7,
      topK: kb.topK ?? 4,
      scoreThreshold: kb.scoreThreshold ?? 0.45,
      rerankEnabled: kb.rerankEnabled ?? true,
      rerankModel: kb.rerankModel || 'bge-reranker-v2-m3',
      docs: (kb.docs || []).map((doc) => {
        const chunks =
          Array.isArray(doc.chunks) && doc.chunks.length > 0
            ? doc.chunks
            : splitDocumentIntoChunks(doc.content || '', {
                delimiter: doc.delimiter || delimiter,
                chunkSize: doc.chunkSize || chunkSize,
                chunkOverlap: doc.chunkOverlap ?? chunkOverlap,
              });
        return {
          ...doc,
          sourceType: doc.sourceType || 'text',
          enabled: doc.enabled ?? true,
          indexStatus: doc.indexStatus || 'indexed',
          charCount: doc.charCount ?? (doc.content || '').length,
          chunks,
          chunkCount: chunks.length,
          hitCount: doc.hitCount ?? 0,
        };
      }),
    };
  });
}

function hydrateDatasets(datasets: PlatformDatabase['datasets']): PlatformDatabase['datasets'] {
  return datasets.map((ds) => ({
    ...ds,
    format: ds.format || (ds.type === 'dpo' ? 'dpo_jsonl' : 'openai_jsonl'),
    versions: Array.isArray(ds.versions) ? ds.versions : [],
    samples: (ds.samples || []).map((s) => {
      const rawQ = String(s.quality);
      const normalizedQuality: 'gold' | 'verified' | 'needs_review' =
        rawQ === 'gold'
          ? 'gold'
          : rawQ === 'verified' || rawQ === 'silver'
          ? 'verified'
          : 'needs_review';
      return {
        ...s,
        sourceType: s.sourceType || (s.sourceTaskId ? 'task' : 'manual'),
        quality: normalizedQuality,
      };
    }),
  }));
}

function normalizeGuardrailRule(rule: Partial<GuardrailRule>, index: number): GuardrailRule {
  const id = rule.id || `gr_migrated_${index + 1}`;
  const name = rule.name || '未命名风控策略';
  const type: 'regex' | 'keyword' = rule.type === 'keyword' ? 'keyword' : 'regex';
  const matchType: GuardrailMatchType = rule.matchType || type;
  const inferredCategory: GuardrailCategory =
    rule.category ||
    (id.includes('pii') || name.includes('手机') || name.includes('脱敏') || name.includes('隐私')
      ? 'pii'
      : id.includes('inject') || name.includes('注入') || name.includes('越狱')
      ? 'prompt_injection'
      : id.includes('secret') || name.includes('密钥') || name.includes('凭证')
      ? 'output_compliance'
      : 'content_safety');
  return {
    id,
    name,
    type,
    category: inferredCategory,
    stage: rule.stage || 'both',
    matchType,
    severity: rule.severity || (rule.action === 'mask' ? 'medium' : 'high'),
    pattern: rule.pattern || '',
    maxLength: rule.maxLength,
    action: rule.action || 'block',
    replacement: rule.replacement,
    blockMessage: rule.blockMessage,
    scope: rule.scope || 'all',
    targetBizLineIds: rule.targetBizLineIds,
    targetAppIds: rule.targetAppIds,
    triggerAlert: rule.triggerAlert ?? rule.action === 'block',
    enabled: rule.enabled ?? true,
    hitCount: rule.hitCount ?? 0,
    description: rule.description || '',
    updateTime: rule.updateTime || '2026-06-09 09:00:00',
  };
}

/**
 * 幂等的数据结构补全与平滑迁移：
 * 保证旧版持久化快照升级后，新增的模型运管、多机部署、企业级安全护栏、调用链路详情均保持完整一致。
 */
export function hydratePlatformDatabase(
  candidate: Partial<PlatformDatabase>,
  seed: PlatformDatabase
): PlatformDatabase {
  const rawKbs = Array.isArray(candidate.knowledgeBases)
    ? candidate.knowledgeBases
    : seed.knowledgeBases;
  const rawDatasets = Array.isArray(candidate.datasets)
    ? candidate.datasets
    : seed.datasets;
  const deployments = Array.isArray(candidate.deployments)
    ? candidate.deployments
    : seed.deployments;

  // 1. 模型列表补全：若部署实例引用了种子内置自托管模型但旧库缺失，则自动补全
  const baseModels = Array.isArray(candidate.models) ? [...candidate.models] : [...seed.models];
  const modelIdSet = new Set(baseModels.map((m) => m.id));
  for (const dep of deployments) {
    if (dep.modelId && !modelIdSet.has(dep.modelId)) {
      const seedModel = seed.models.find((m) => m.id === dep.modelId);
      if (seedModel) {
        baseModels.push(seedModel);
        modelIdSet.add(seedModel.id);
      }
    }
  }

  // 2. 渠道列表补全：确保自托管模型至少有一条对应渠道可用
  const baseChannels = Array.isArray(candidate.channels)
    ? [...candidate.channels]
    : [...seed.channels];
  const seedClusterChannel = seed.channels.find((c) => c.models.includes('qwen2.5-72b-aibase-sft'));
  const hasClusterChannel = baseChannels.some((c) =>
    c.models.includes('qwen2.5-72b-aibase-sft')
  );
  let hydratedDeployments = deployments;
  if (seedClusterChannel && !hasClusterChannel && modelIdSet.has('qwen2.5-72b-aibase-sft')) {
    const nextChannelId = baseChannels.reduce((max, c) => Math.max(max, c.id), 0) + 1;
    baseChannels.push({
      ...seedClusterChannel,
      id: nextChannelId,
    });
    hydratedDeployments = deployments.map((d) =>
      d.modelId === 'qwen2.5-72b-aibase-sft'
        ? { ...d, mountedChannelId: nextChannelId }
        : d
    );
  }

  // 3. 安全护栏策略升级：补全缺失的企业级字段，并在旧版仅含基础规则时合并新增的内置防护规则
  let guardrailRules: GuardrailRule[];
  if (Array.isArray(candidate.guardrailRules) && candidate.guardrailRules.length > 0) {
    const isLegacyRules = candidate.guardrailRules.every((r) => !r.matchType);
    const normalizedExisting = candidate.guardrailRules.map((r, i) =>
      normalizeGuardrailRule(r, i)
    );
    if (isLegacyRules) {
      const existingIds = new Set(normalizedExisting.map((r) => r.id));
      const missingSeedRules = seed.guardrailRules.filter((sr) => !existingIds.has(sr.id));
      guardrailRules = [...normalizedExisting, ...missingSeedRules];
    } else {
      guardrailRules = normalizedExisting;
    }
  } else {
    guardrailRules = seed.guardrailRules;
  }

  // 4. 任务链路追踪补全：为历史种子任务补齐完整 trace 字段
  const seedTaskTraceMap = new Map(
    seed.tasks.filter((t) => t.trace).map((t) => [t.id, t.trace])
  );
  const hydratedTasks = (Array.isArray(candidate.tasks) ? candidate.tasks : seed.tasks).map(
    (task) => {
      if (task.trace) return task;
      const seedTrace = seedTaskTraceMap.get(task.id);
      return seedTrace ? { ...task, trace: seedTrace } : task;
    }
  );

  return {
    ...seed,
    ...candidate,
    models: baseModels,
    channels: baseChannels,
    tasks: hydratedTasks,
    computeNodes: Array.isArray(candidate.computeNodes)
      ? candidate.computeNodes
      : seed.computeNodes,
    trainingJobs: Array.isArray(candidate.trainingJobs)
      ? candidate.trainingJobs
      : seed.trainingJobs,
    deployments: hydratedDeployments,
    evaluations: Array.isArray(candidate.evaluations)
      ? candidate.evaluations
      : seed.evaluations,
    guardrailRules,
    guardrailLogs: Array.isArray(candidate.guardrailLogs)
      ? candidate.guardrailLogs
      : seed.guardrailLogs,
    knowledgeBases: hydrateKnowledgeBases(rawKbs),
    datasets: hydrateDatasets(rawDatasets),
    alertRules: Array.isArray(candidate.alertRules) ? candidate.alertRules : seed.alertRules,
    alertLogs: Array.isArray(candidate.alertLogs) ? candidate.alertLogs : seed.alertLogs,
  };
}
