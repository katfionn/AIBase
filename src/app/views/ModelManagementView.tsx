import { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Edit2,
  Trash2,
  X,
  Activity,
  ChevronUp,
  ChevronDown,
  RotateCcw,
  Eye,
  ClipboardCheck,
  CloudDownload,
  AlertTriangle,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import type {
  ModelCapabilities,
  ModelConfig,
  ModelInputModality,
  ModelOutputModality,
  ModelProviderChannel,
  ModelType,
} from '../types/platform';
import {
  fetchChannelModelMetadata,
  saveChannelSecret,
  testChannelLatency,
} from '../services/dataAdapter';
import { DataTableFooter } from '../components/platform/DataTableFooter';
import { ConfirmModal } from '../components/platform/ConfirmModal';
import { formatDateTime } from '../utils/formatDate';
import { inferModalityFromModel } from '../utils/multimodalEvaluation';
import {
  applySyncedMetadataToModel,
  detectMetadataSyncConflict,
  inferDefaultCapabilities,
  normalizeModelConfig,
  type DiscoveredRemoteModelMetadata,
  type MetadataSyncConflict,
} from '../utils/modelConfigRegistry';
import {
  analyzeFixedDownstreamImpact,
  applyModelGovernanceCascade,
  enforceIntrinsicModalityConstraints,
  type ModelGovernanceImpact,
} from '../utils/modelGovernance';
import { ProviderIcon } from '../components/models/ProviderIcon';
import { ModelHyperparamEditor } from '../components/models/ModelHyperparamEditor';
import { ModelMetadataSyncModal } from '../components/models/ModelMetadataSyncModal';

const MODEL_TYPES: ModelType[] = ['语言模型', '生图模型', '语音模型', '视频模型', '向量模型'];
const PROVIDERS = [
  '自建集群',
  'OpenAI',
  'Anthropic',
  '火山引擎',
  '阿里云',
  '快手可灵',
  'Google',
  'DeepSeek',
  'OpenRouter',
  'Fireworks',
  'One-API 聚合',
];

const INPUT_MODALITY_OPTIONS: { id: ModelInputModality; label: string }[] = [
  { id: 'text', label: '文本' },
  { id: 'image', label: '图片' },
  { id: 'audio', label: '音频' },
  { id: 'video', label: '视频' },
  { id: 'file', label: '文档/文件' },
];

const OUTPUT_MODALITY_OPTIONS: { id: ModelOutputModality; label: string }[] = [
  { id: 'text', label: '文本' },
  { id: 'image', label: '图片' },
  { id: 'audio', label: '音频' },
  { id: 'video', label: '视频' },
  { id: 'embedding', label: '向量' },
];

const CAPABILITY_FEATURE_OPTIONS: { key: keyof Pick<ModelCapabilities, 'functionCalling' | 'structuredOutputs' | 'reasoning' | 'streaming' | 'webSearch' | 'promptCaching'>; label: string }[] = [
  { key: 'functionCalling', label: '工具调用' },
  { key: 'structuredOutputs', label: 'JSON 结构化' },
  { key: 'reasoning', label: '深度推理' },
  { key: 'streaming', label: '流式输出' },
  { key: 'webSearch', label: '联网检索' },
  { key: 'promptCaching', label: 'Prompt 缓存' },
];

function formatModelSpec(m: ModelConfig): string {
  if (m.type === '语言模型') {
    const ctx = m.maxContext >= 1000 ? `${Math.round(m.maxContext / 1000)}K` : String(m.maxContext);
    const out = m.maxResponseTokens >= 1000 ? `${Math.round(m.maxResponseTokens / 1000)}K` : String(m.maxResponseTokens);
    return `${ctx} 上下文 / ${out} 输出`;
  }
  if (m.type === '生图模型') {
    return `${m.maxContext} 字符上限${m.supportsVision ? ' · 支持参考图' : ''}`;
  }
  if (m.type === '语音模型') {
    return `单次上限 ${m.maxContext} 字符`;
  }
  if (m.type === '视频模型') {
    return `${m.maxContext} 字符上限${m.supportsVision ? ' · 支持首尾帧' : ''}`;
  }
  return `${m.maxContext} Tokens · 检索专用`;
}

export function ModelManagementView() {
  const {
    db,
    runtimeMode,
    upsertModel,
    toggleModelEnabled,
    deleteModel,
    upsertChannel,
    deleteChannel,
    adjustChannelPriority,
    updateDb,
    launchEvaluationWithIntent,
  } = usePlatform();

  const handleLaunchModelEval = (m: ModelConfig) => {
    const modality = inferModalityFromModel(m);
    launchEvaluationWithIntent({
      modality,
      targetModelIds: [m.id],
      name: `${m.id} 专项评测`,
      sourceModule: 'models',
    });
    toast.success(`已载入 ${m.id}，跳转至模型评测`);
  };

  const [activeTab, setActiveTab] = useState<'available' | 'config' | 'channel'>('available');
  const [inspectModelId, setInspectModelId] = useState<string | null>(null);

  // 过滤状态
  const [providerFilter, setProviderFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [openSourceFilter, setOpenSourceFilter] = useState<'' | 'open' | 'closed'>('');
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // 模型编辑抽屉
  const [modelDrawerOpen, setModelDrawerOpen] = useState(false);
  const [isEditingModel, setIsEditingModel] = useState(false);
  const [modelForm, setModelForm] = useState<ModelConfig>(() =>
    normalizeModelConfig({
      id: '',
      provider: 'OpenAI',
      alias: '',
      type: '语言模型',
      maxContext: 128000,
      maxResponseTokens: 16384,
      maxTemperature: 2.0,
      supportsTools: true,
      supportsVision: false,
      supportsJsonMode: true,
      costRule: '1.0 积分 / 1K Tokens',
      defaultSystemPrompt: '',
      enabled: true,
      tags: ['128k'],
      isOpenSource: false,
      hyperparametersEnabled: true,
      hyperparameters: [],
    })
  );
  const [modelErrors, setModelErrors] = useState<Record<string, string>>({});
  const [deleteModelId, setDeleteModelId] = useState<string | null>(null);

  // 单模型从渠道拉取基础信息状态
  const [singleSyncChannelId, setSingleSyncChannelId] = useState<number>(0);
  const [singleSyncing, setSingleSyncing] = useState(false);
  const [pendingSingleSync, setPendingSingleSync] = useState<{
    remote: DiscoveredRemoteModelMetadata;
    channel: ModelProviderChannel;
    conflict: MetadataSyncConflict;
  } | null>(null);

  // 渠道批量拉取模型信息弹窗
  const [syncModalChannel, setSyncModalChannel] = useState<ModelProviderChannel | null>(null);

  // 保存模型变更前的下级固定引用影响二次确认
  const [pendingModelImpact, setPendingModelImpact] = useState<{
    candidate: ModelConfig;
    impact: ModelGovernanceImpact;
  } | null>(null);

  // 渠道编辑抽屉
  const [channelDrawerOpen, setChannelDrawerOpen] = useState(false);
  const [editingChannelId, setEditingChannelId] = useState<number | null>(null);
  const [savingChannel, setSavingChannel] = useState(false);
  const [channelForm, setChannelForm] = useState({
    name: '',
    provider: 'OpenAI',
    status: 'enabled' as 'enabled' | 'disabled',
    priority: 5,
    models: [] as string[],
    proxyUrl: 'https://api.openai.com/v1',
    rawApiKey: '',
    apiKeyMasked: '',
    hasApiKey: false,
  });
  const [channelErrors, setChannelErrors] = useState<Record<string, string>>({});
  const [deleteChannelId, setDeleteChannelId] = useState<number | null>(null);
  const [testingChannelId, setTestingChannelId] = useState<number | null>(null);

  const normalizedModels = useMemo(() => db.models.map((m) => normalizeModelConfig(m)), [db.models]);

  const filteredModels = useMemo(() => {
    return normalizedModels.filter((m) => {
      if (activeTab === 'available' && !m.enabled) return false;
      if (providerFilter && m.provider !== providerFilter) return false;
      if (typeFilter && m.type !== typeFilter) return false;
      if (openSourceFilter === 'open' && !m.isOpenSource) return false;
      if (openSourceFilter === 'closed' && m.isOpenSource) return false;
      const q = searchText.trim().toLowerCase();
      if (q && !m.id.toLowerCase().includes(q) && !m.alias.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [normalizedModels, activeTab, providerFilter, typeFilter, openSourceFilter, searchText]);

  const pagedModels = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredModels.slice(start, start + pageSize);
  }, [filteredModels, page, pageSize]);

  const sortedChannels = useMemo(
    () => [...db.channels].sort((a, b) => b.priority - a.priority || a.id - b.id),
    [db.channels]
  );

  // 按模型实时聚合调用量、成功率、平均耗时、Token 与积分消耗
  const modelMetricsMap = useMemo(() => {
    const map: Record<
      string,
      { calls: number; success: number; avgLatencyMs: number; totalTokens: number; totalCredits: number }
    > = {};
    const latencyTotals: Record<string, { sum: number; count: number }> = {};

    for (const t of db.tasks) {
      const mid = t.modelId;
      if (!mid) continue;
      if (!map[mid]) {
        map[mid] = { calls: 0, success: 0, avgLatencyMs: 0, totalTokens: 0, totalCredits: 0 };
        latencyTotals[mid] = { sum: 0, count: 0 };
      }
      map[mid].calls += 1;
      if (t.status === 'completed') map[mid].success += 1;
      map[mid].totalTokens += t.estimatedTokens || 0;
      map[mid].totalCredits = Number((map[mid].totalCredits + (t.estimatedCredits || 0)).toFixed(2));
      if (t.durationMs) {
        latencyTotals[mid].sum += t.durationMs;
        latencyTotals[mid].count += 1;
      }
    }
    for (const mid of Object.keys(map)) {
      const lt = latencyTotals[mid];
      map[mid].avgLatencyMs = lt.count > 0 ? Math.round(lt.sum / lt.count) : 0;
    }
    return map;
  }, [db.tasks]);

  const inspectModelTasks = useMemo(
    () => (inspectModelId ? db.tasks.filter((t) => t.modelId === inspectModelId) : []),
    [db.tasks, inspectModelId]
  );

  const openCreateModel = () => {
    setIsEditingModel(false);
    setModelErrors({});
    const defaultChannel = sortedChannels.find((c) => c.status === 'enabled') || sortedChannels[0];
    setSingleSyncChannelId(defaultChannel?.id || 0);
    setModelForm(
      normalizeModelConfig({
        id: '',
        provider: 'OpenAI',
        alias: '',
        type: '语言模型',
        maxContext: 128000,
        maxResponseTokens: 8192,
        maxTemperature: 2.0,
        supportsTools: true,
        supportsVision: false,
        supportsJsonMode: true,
        costRule: '1.0 积分 / 1K Tokens',
        defaultSystemPrompt: '',
        enabled: true,
        tags: ['128k', '工具调用'],
        isOpenSource: false,
        hyperparametersEnabled: true,
        hyperparameters: [],
      })
    );
    setModelDrawerOpen(true);
  };

  const openEditModel = (m: ModelConfig) => {
    const normalized = normalizeModelConfig(m);
    setIsEditingModel(true);
    setModelErrors({});
    const boundChannel =
      sortedChannels.find((c) => c.models.includes(normalized.id)) ||
      sortedChannels.find((c) => c.status === 'enabled') ||
      sortedChannels[0];
    setSingleSyncChannelId(boundChannel?.id || 0);
    setModelForm({
      ...normalized,
      capabilities: normalized.capabilities
        ? {
            ...normalized.capabilities,
            inputModalities: [...normalized.capabilities.inputModalities],
            outputModalities: [...normalized.capabilities.outputModalities],
          }
        : inferDefaultCapabilities(normalized),
      hyperparameters: (normalized.hyperparameters || []).map((h) => ({ ...h })),
    });
    setModelDrawerOpen(true);
  };

  const handleModelTypeChange = (nextType: ModelType) => {
    setModelForm((prev) => {
      const updated = { ...prev, type: nextType };
      return {
        ...updated,
        capabilities: inferDefaultCapabilities(updated),
      };
    });
  };

  const toggleInputModality = (mod: ModelInputModality) => {
    const caps = modelForm.capabilities || inferDefaultCapabilities(modelForm);
    const nextInputs = caps.inputModalities.includes(mod)
      ? caps.inputModalities.filter((x) => x !== mod)
      : [...caps.inputModalities, mod];
    const check = enforceIntrinsicModalityConstraints(modelForm.type, nextInputs, caps.outputModalities);
    if (!check.ok) {
      toast.error(check.error || '模型至少需保留一项输入模态，不可全部取消');
      return;
    }
    setModelForm((prev) => {
      const prevCaps = prev.capabilities || inferDefaultCapabilities(prev);
      return {
        ...prev,
        supportsVision: check.inputs.includes('image'),
        capabilities: {
          ...prevCaps,
          inputModalities: check.inputs,
        },
      };
    });
  };

  const toggleOutputModality = (mod: ModelOutputModality) => {
    const caps = modelForm.capabilities || inferDefaultCapabilities(modelForm);
    const nextOutputs = caps.outputModalities.includes(mod)
      ? caps.outputModalities.filter((x) => x !== mod)
      : [...caps.outputModalities, mod];
    const check = enforceIntrinsicModalityConstraints(modelForm.type, caps.inputModalities, nextOutputs);
    if (!check.ok) {
      toast.error(check.error || '模型至少需保留一项输出模态，不可全部取消');
      return;
    }
    setModelForm((prev) => {
      const prevCaps = prev.capabilities || inferDefaultCapabilities(prev);
      return {
        ...prev,
        capabilities: {
          ...prevCaps,
          outputModalities: check.outputs,
        },
      };
    });
  };

  const toggleCapabilityFeature = (
    key: keyof Pick<
      ModelCapabilities,
      'functionCalling' | 'structuredOutputs' | 'reasoning' | 'streaming' | 'webSearch' | 'promptCaching'
    >
  ) => {
    setModelForm((prev) => {
      const caps = prev.capabilities || inferDefaultCapabilities(prev);
      const nextVal = !caps[key];
      return {
        ...prev,
        supportsTools: key === 'functionCalling' ? nextVal : prev.supportsTools,
        supportsJsonMode: key === 'structuredOutputs' ? nextVal : prev.supportsJsonMode,
        capabilities: { ...caps, [key]: nextVal },
      };
    });
  };

  const applySingleRemoteMetadata = (
    remote: DiscoveredRemoteModelMetadata,
    channel: ModelProviderChannel
  ) => {
    const merged = applySyncedMetadataToModel(
      modelForm,
      remote,
      { id: channel.id, name: channel.name, provider: channel.provider },
      formatDateTime()
    );
    setModelForm(merged);
    toast.success(`已从渠道「${channel.name}」拉取「${remote.id}」基础信息（保存后生效）`);
  };

  const handlePullSingleModelMetadata = async () => {
    const targetId = modelForm.id.trim();
    if (!targetId) {
      toast.error('请先填写模型 ID，再从渠道拉取基础信息');
      return;
    }
    const channel = db.channels.find((c) => c.id === singleSyncChannelId);
    if (!channel) {
      toast.error('请先选择一个可用的模型渠道');
      return;
    }
    setSingleSyncing(true);
    try {
      const res = await fetchChannelModelMetadata(runtimeMode, channel);
      if (!res.ok) {
        toast.error(res.error || '从渠道拉取模型信息失败');
        return;
      }
      const matched =
        res.models.find((m) => m.id.toLowerCase() === targetId.toLowerCase()) ||
        res.models.find((m) => m.id.toLowerCase().endsWith(`/${targetId.toLowerCase()}`));
      if (!matched) {
        toast.error(`渠道「${channel.name}」返回的模型目录中未找到「${targetId}」`);
        return;
      }
      const conflict = detectMetadataSyncConflict(modelForm, {
        id: channel.id,
        name: channel.name,
      });
      if (conflict.hasConflict) {
        setPendingSingleSync({ remote: matched, channel, conflict });
        return;
      }
      applySingleRemoteMetadata(matched, channel);
    } finally {
      setSingleSyncing(false);
    }
  };

  const handleSaveModel = () => {
    const errs: Record<string, string> = {};
    if (!modelForm.id.trim()) errs.id = '请输入模型 ID';
    if (!isEditingModel && db.models.some((m) => m.id === modelForm.id.trim())) {
      errs.id = '模型 ID 已存在';
    }
    if (typeof modelForm.isOpenSource !== 'boolean') {
      errs.isOpenSource = '请选择模型是否开源';
    }
    if (!modelForm.maxContext || modelForm.maxContext <= 0) errs.maxContext = '请输入有效的最大上下文窗口';
    if (modelForm.type === '语言模型' && (!modelForm.maxResponseTokens || modelForm.maxResponseTokens <= 0)) {
      errs.maxResponseTokens = '语言模型必须填写最大响应 Tokens';
    }
    if (Object.keys(errs).length > 0) {
      setModelErrors(errs);
      return;
    }

    const caps = modelForm.capabilities || inferDefaultCapabilities(modelForm);
    const cleanedHyperparams = (modelForm.hyperparameters || [])
      .filter((h) => h.key.trim().length > 0)
      .map((h) => ({ ...h, key: h.key.trim() }));

    const computedTags: string[] = [];
    if (modelForm.type === '语言模型') {
      if (modelForm.maxContext >= 1000) computedTags.push(`${Math.round(modelForm.maxContext / 1000)}k`);
      if (caps.inputModalities.includes('image') || modelForm.supportsVision) computedTags.push('视觉');
      if (caps.functionCalling || modelForm.supportsTools) computedTags.push('工具调用');
      if (caps.structuredOutputs || modelForm.supportsJsonMode) computedTags.push('JSON');
      if (caps.reasoning) computedTags.push('深度推理');
    } else if (modelForm.type === '生图模型') {
      computedTags.push('文生图');
      if (caps.inputModalities.includes('image') || modelForm.supportsVision) computedTags.push('图生图');
    } else if (modelForm.type === '语音模型') {
      computedTags.push('多音色', 'HD音频');
    } else if (modelForm.type === '视频模型') {
      computedTags.push('文生视频');
      if (caps.inputModalities.includes('image') || modelForm.supportsVision) computedTags.push('首尾帧');
    } else {
      computedTags.push('向量化');
    }

    const modCheck = enforceIntrinsicModalityConstraints(
      modelForm.type,
      caps.inputModalities,
      caps.outputModalities
    );
    if (!modCheck.ok) {
      toast.error(modCheck.error || '模型至少需保留一项输入与输出模态');
      return;
    }
    const safeCaps: ModelCapabilities = {
      ...caps,
      inputModalities: modCheck.inputs,
      outputModalities: modCheck.outputs,
    };
    const candidateModel = normalizeModelConfig({
      ...modelForm,
      id: modelForm.id.trim(),
      alias: modelForm.alias.trim() || modelForm.id.trim(),
      isOpenSource: Boolean(modelForm.isOpenSource),
      maxResponseTokens: modelForm.type === '语言模型' ? modelForm.maxResponseTokens : 0,
      maxTemperature: modelForm.type === '语言模型' ? modelForm.maxTemperature : 1.0,
      supportsTools: modelForm.type === '语言模型' ? Boolean(safeCaps.functionCalling) : false,
      supportsVision: safeCaps.inputModalities.includes('image'),
      supportsJsonMode: modelForm.type === '语言模型' ? Boolean(safeCaps.structuredOutputs) : false,
      capabilities: safeCaps,
      hyperparametersEnabled: modelForm.hyperparametersEnabled !== false,
      hyperparameters: cleanedHyperparams,
      defaultSystemPrompt: modelForm.type === '语言模型' ? modelForm.defaultSystemPrompt : '',
      tags: computedTags.length > 0 ? computedTags : modelForm.tags,
    });

    if (isEditingModel) {
      const prevModel = db.models.find((m) => m.id === candidateModel.id);
      if (prevModel) {
        const impact = analyzeFixedDownstreamImpact(db, prevModel, candidateModel);
        if (impact.needsConfirmation) {
          setPendingModelImpact({ candidate: candidateModel, impact });
          return;
        }
        upsertModel(candidateModel);
        if (impact.fixedReferences.length > 0 && impact.valueChangedParams.length > 0) {
          toast.success(
            `模型配置已更新，默认值变更已实时同步至 ${impact.fixedReferences.length} 项下级配置`
          );
        } else {
          toast.success('模型配置与调用超参数已更新');
        }
        setModelDrawerOpen(false);
        return;
      }
    }

    upsertModel(candidateModel);
    toast.success(isEditingModel ? '模型配置与调用超参数已更新' : '已新增模型配置');
    setModelDrawerOpen(false);
  };

  const handleConfirmPendingModelImpact = () => {
    if (!pendingModelImpact) return;
    const { candidate, impact } = pendingModelImpact;
    upsertModel(candidate);
    toast.success(
      `模型配置已更新，已实时同步至 ${impact.fixedReferences.length} 项下级固定引用（历史日志快照保持不变）`
    );
    setPendingModelImpact(null);
    setModelDrawerOpen(false);
  };

  const handleApplyChannelBatchSync = (
    syncedModels: ModelConfig[],
    bindNewModelIdsToChannel: string[]
  ) => {
    if (!syncModalChannel) return;
    const channelId = syncModalChannel.id;
    const nowStr = formatDateTime();
    updateDb((prev) => {
      let currentDb = prev;
      for (const sm of syncedModels) {
        const prevModel = currentDb.models.find((m) => m.id.toLowerCase() === sm.id.toLowerCase());
        const normalizedNext = normalizeModelConfig(sm);
        if (prevModel) {
          const cascaded = applyModelGovernanceCascade(currentDb, prevModel, normalizedNext, nowStr);
          currentDb = cascaded.nextDb;
        } else {
          currentDb = {
            ...currentDb,
            models: [...currentDb.models, normalizedNext],
          };
        }
      }
      const nextChannels = currentDb.channels.map((ch) => {
        if (ch.id !== channelId) return ch;
        const mergedIds = Array.from(new Set([...ch.models, ...bindNewModelIdsToChannel]));
        return { ...ch, models: mergedIds };
      });
      return {
        ...currentDb,
        channels: nextChannels,
      };
    });
  };

  const openCreateChannel = () => {
    setEditingChannelId(null);
    setChannelErrors({});
    setChannelForm({
      name: '',
      provider: 'OpenAI',
      status: 'enabled',
      priority: 5,
      models: db.models.filter((m) => m.enabled).slice(0, 2).map((m) => m.id),
      proxyUrl: 'https://api.openai.com/v1',
      rawApiKey: '',
      apiKeyMasked: '',
      hasApiKey: false,
    });
    setChannelDrawerOpen(true);
  };

  const openEditChannel = (c: ModelProviderChannel) => {
    setEditingChannelId(c.id);
    setChannelErrors({});
    setChannelForm({
      name: c.name,
      provider: c.provider,
      status: c.status,
      priority: c.priority,
      models: [...c.models],
      proxyUrl: c.proxyUrl,
      rawApiKey: '',
      apiKeyMasked: c.apiKeyMasked,
      hasApiKey: c.hasApiKey,
    });
    setChannelDrawerOpen(true);
  };

  const handleSaveChannel = async () => {
    const errs: Record<string, string> = {};
    if (!channelForm.name.trim()) errs.name = '请输入渠道名称';
    if (channelForm.models.length === 0) errs.models = '请至少挂载一个模型';
    if (!/^https?:\/\/.+/.test(channelForm.proxyUrl.trim())) {
      errs.proxyUrl = '代理地址需以 http:// 或 https:// 开头';
    }
    if (Object.keys(errs).length > 0) {
      setChannelErrors(errs);
      return;
    }

    const maskKey = (raw: string, fallback: string) => {
      const clean = raw.trim();
      if (!clean) return fallback || '未配置密钥';
      if (clean.length <= 8) return '••••••••';
      return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`;
    };

    const targetChannelId =
      editingChannelId || db.channels.reduce((max, c) => Math.max(max, c.id), 0) + 1;

    const cleanRawKey = channelForm.rawApiKey.trim();
    const channelPayload: ModelProviderChannel = {
      id: targetChannelId,
      name: channelForm.name.trim(),
      provider: channelForm.provider,
      status: channelForm.status,
      priority: channelForm.priority,
      models: channelForm.models.map((m) => m.trim()).filter(Boolean),
      proxyUrl: channelForm.proxyUrl.trim(),
      apiKeyMasked: maskKey(cleanRawKey, channelForm.apiKeyMasked),
      hasApiKey: Boolean(cleanRawKey || channelForm.hasApiKey),
    };

    setSavingChannel(true);
    try {
      // 原子化保存渠道密钥：生产模式携带完整 channel 快照避免 /api/db 防抖竞态导致 404 丢密钥
      if (cleanRawKey) {
        const secretRes = await saveChannelSecret(
          runtimeMode,
          targetChannelId,
          cleanRawKey,
          channelPayload
        );
        if (!secretRes.ok) {
          toast.error(secretRes.error || '渠道密钥保存失败，请检查权限或重试');
          return;
        }
        if (secretRes.apiKeyMasked) {
          channelPayload.apiKeyMasked = secretRes.apiKeyMasked;
        }
        channelPayload.hasApiKey = true;
      }

      upsertChannel({
        id: targetChannelId,
        name: channelPayload.name,
        provider: channelPayload.provider,
        status: channelPayload.status,
        priority: channelPayload.priority,
        models: channelPayload.models,
        proxyUrl: channelPayload.proxyUrl,
        apiKeyMasked: channelPayload.apiKeyMasked,
        hasApiKey: channelPayload.hasApiKey,
      });

      toast.success(
        cleanRawKey
          ? editingChannelId
            ? '模型渠道与 API 密钥已安全保存生效'
            : '新模型渠道与 API 密钥已挂载生效'
          : editingChannelId
            ? '模型渠道配置已更新'
            : '新模型渠道已挂载生效'
      );
      setChannelDrawerOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存模型渠道失败');
    } finally {
      setSavingChannel(false);
    }
  };

  const handlePingChannel = async (ch: ModelProviderChannel) => {
    setTestingChannelId(ch.id);
    try {
      const res = await testChannelLatency(runtimeMode, ch.id, ch);
      updateDb((prev) => ({
        ...prev,
        channels: prev.channels.map((c) =>
          c.id === ch.id
            ? {
                ...c,
                latencyMs: res.latencyMs,
                lastCheckedAt: formatDateTime(),
              }
            : c
        ),
      }));
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch {
      toast.error('渠道探活失败');
    } finally {
      setTestingChannelId(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
      {/* 顶部三 Tab：可用模型 / 模型配置 / 供应商渠道 */}
      <div className="px-5 pt-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-6 overflow-x-auto">
          {[
            { id: 'available', label: `可用模型 (${db.models.filter((m) => m.enabled).length})` },
            { id: 'config', label: `模型配置 (${db.models.length})` },
            { id: 'channel', label: `供应商渠道 (${db.channels.length})` },
          ].map((tab) => (
            <button
              type="button"
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id as 'available' | 'config' | 'channel');
                setPage(1);
              }}
              className={`pb-2.5 border-b-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tab.id
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 工具过滤栏（仅模型列表与渠道页展示） */}
      {(activeTab === 'available' || activeTab === 'config') && (
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={providerFilter}
              onChange={(e) => {
                setProviderFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="">全部提供商</option>
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="">全部模型类型</option>
              {MODEL_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={openSourceFilter}
              onChange={(e) => {
                setOpenSourceFilter(e.target.value as '' | 'open' | 'closed');
                setPage(1);
              }}
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="">开源/闭源全部</option>
              <option value="open">仅开源模型</option>
              <option value="closed">仅闭源模型</option>
            </select>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setPage(1);
                }}
                placeholder="按模型 ID 或别名搜索"
                className="h-8 pl-8 pr-3 w-52 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>
            {(providerFilter || typeFilter || openSourceFilter || searchText) && (
              <button
                type="button"
                onClick={() => {
                  setProviderFilter('');
                  setTypeFilter('');
                  setOpenSourceFilter('');
                  setSearchText('');
                  setPage(1);
                }}
                className="h-8 px-2.5 text-xs text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw size={13} /> 重置
              </button>
            )}
          </div>

          {activeTab === 'config' && (
            <button
              type="button"
              onClick={openCreateModel}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus size={15} /> 新增模型
            </button>
          )}
        </div>
      )}

      {activeTab === 'channel' && (
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={openCreateChannel}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus size={15} /> 新增渠道
          </button>
        </div>
      )}

      {/* Tab 1: 可用模型（含真实聚合调用统计与调用明细下钻） */}
      {activeTab === 'available' && (
        <>
          <div className="flex-1 overflow-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 sticky top-0 z-10">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">模型 ID / 别名</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500">提供商 / 类型</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500">调用量 / 成功率</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500">平均耗时</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500">累计 Token / 积分</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500">计费规则</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {pagedModels.map((m) => {
                  const st = modelMetricsMap[m.id];
                  const rate = st && st.calls > 0 ? Math.round((st.success / st.calls) * 100) : null;
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <ProviderIcon provider={m.provider} size={18} />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-slate-900">{m.id}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                  m.isOpenSource
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {m.isOpenSource ? '开源' : '闭源'}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">{m.alias}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <span>{m.provider}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{m.type}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs whitespace-nowrap tabular-nums">
                        <span className="font-semibold text-slate-900">{st ? st.calls : 0} 次</span>
                        <span
                          className={`ml-2 text-[11px] ${
                            rate === null
                              ? 'text-slate-400'
                              : rate >= 90
                              ? 'text-emerald-600'
                              : 'text-amber-600'
                          }`}
                        >
                          {rate === null ? '暂无记录' : `成功率 ${rate}%`}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {st && st.avgLatencyMs > 0 ? `${st.avgLatencyMs}ms` : '--'}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        <div>{st ? st.totalTokens.toLocaleString() : 0} tok</div>
                        <div className="text-[11px] text-slate-400">{st ? st.totalCredits : 0} 积分</div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {m.costRule}
                      </td>
                      <td className="px-5 py-3.5 text-xs whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleLaunchModelEval(m)}
                            className="text-indigo-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ClipboardCheck size={13} /> 发起评测
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspectModelId(m.id)}
                            className="text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye size={13} /> 调用明细
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <DataTableFooter
            total={filteredModels.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}

      {/* Tab 2: 模型配置 */}
      {activeTab === 'config' && (
        <>
          <div className="flex-1 overflow-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 sticky top-0 z-10">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">模型 ID / 特性</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500">提供商</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500">属性 / 类型</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500">规格 / 调用超参</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500">启用状态</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {pagedModels.map((m) => {
                  const hpCount = (m.hyperparameters || []).filter((h) => h.key.trim()).length;
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <ProviderIcon provider={m.provider} size={18} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-xs font-semibold text-slate-900">{m.id}</span>
                              {m.metadataSync && (
                                <span
                                  title={`基础信息上次由渠道「${m.metadataSync.channelName}」同步于 ${m.metadataSync.syncedAt}`}
                                  className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px]"
                                >
                                  渠道同步
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {m.alias}
                              {m.tags.length > 0 && <span className="text-slate-400 ml-2">· {m.tags.join(' / ')}</span>}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <ProviderIcon provider={m.provider} size={15} />
                          <span>{m.provider}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              m.isOpenSource
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {m.isOpenSource ? '开源' : '闭源'}
                          </span>
                          <span>{m.type}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <div>{formatModelSpec(m)}</div>
                        <div className="text-[11px] mt-0.5">
                          {m.hyperparametersEnabled === false ? (
                            <span className="text-slate-400">超参已禁用（{hpCount}）</span>
                          ) : hpCount > 0 ? (
                            <span className="text-blue-600">调用超参 {hpCount} 项生效</span>
                          ) : (
                            <span className="text-slate-400">默认调用超参</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={m.enabled}
                          onClick={() => {
                            toggleModelEnabled(m.id);
                            toast.success(`${m.id} 已${m.enabled ? '禁用' : '启用'}`);
                          }}
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                            m.enabled ? 'bg-blue-600' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                              m.enabled ? 'translate-x-[18px]' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-xs space-x-3 whitespace-nowrap">
                        {m.enabled && (
                          <button
                            type="button"
                            onClick={() => handleLaunchModelEval(m)}
                            className="text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ClipboardCheck size={14} /> 评测
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModel(m)}
                          className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit2 size={14} /> 编辑参数
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteModelId(m.id)}
                          className="text-slate-500 hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 size={14} /> 删除
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <DataTableFooter
            total={filteredModels.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}

      {/* Tab 3: 供应商渠道 */}
      {activeTab === 'channel' && (
        <>
          <div className="flex-1 overflow-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 sticky top-0 z-10">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">ID</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">渠道名称</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">供应商</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">挂载模型</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">启用状态 / 延迟</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">优先级</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {sortedChannels.slice((page - 1) * pageSize, page * pageSize).map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-500 tabular-nums">#{c.id}</td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-900">{c.name}</span>
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] ${
                            c.hasApiKey
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700 border border-amber-200/80'
                          }`}
                        >
                          <KeyRound size={10} />
                          {c.hasApiKey ? '已配密钥' : '未配密钥'}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 truncate max-w-[240px]">{c.proxyUrl}</div>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <ProviderIcon provider={c.provider} size={16} />
                        <span>{c.provider}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 max-w-[240px]">
                      <div className="font-mono truncate" title={c.models.join(', ')}>
                        {c.models.slice(0, 2).join(', ')}
                        {c.models.length > 2 && ` +${c.models.length - 2}`}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">共 {c.models.length} 个模型</div>
                    </td>
                    <td className="px-5 py-3.5 text-xs whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={c.status === 'enabled'}
                          onClick={() => {
                            const nextStatus = c.status === 'enabled' ? 'disabled' : 'enabled';
                            upsertChannel({ ...c, status: nextStatus });
                            toast.success(`渠道「${c.name}」已${nextStatus === 'enabled' ? '启用' : '停用'}`);
                          }}
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                            c.status === 'enabled' ? 'bg-blue-600' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                              c.status === 'enabled' ? 'translate-x-[18px]' : 'translate-x-1'
                            }`}
                          />
                        </button>
                        {c.latencyMs ? (
                          <span className="font-mono text-slate-500 tabular-nums">{c.latencyMs}ms</span>
                        ) : (
                          <span className="text-slate-400">未测速</span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <div className="inline-flex items-center border border-slate-200 rounded-md overflow-hidden">
                        <span className="px-2.5 py-1 font-mono text-xs text-slate-800 tabular-nums">{c.priority}</span>
                        <div className="flex flex-col border-l border-slate-200 bg-slate-50">
                          <button
                            type="button"
                            onClick={() => adjustChannelPriority(c.id, 1)}
                            className="px-1 py-0.5 text-slate-500 hover:text-blue-600 cursor-pointer"
                            aria-label="提高优先级"
                          >
                            <ChevronUp size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustChannelPriority(c.id, -1)}
                            className="px-1 py-0.5 text-slate-500 hover:text-blue-600 border-t border-slate-200 cursor-pointer"
                            aria-label="降低优先级"
                          >
                            <ChevronDown size={11} />
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSyncModalChannel(c)}
                        className="text-blue-600 hover:text-blue-700 font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CloudDownload size={13} /> 拉取模型
                      </button>
                      <button
                        type="button"
                        disabled={testingChannelId === c.id}
                        onClick={() => handlePingChannel(c)}
                        className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <Activity size={13} /> {testingChannelId === c.id ? '探活中...' : '测速'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditChannel(c)}
                        className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit2 size={14} /> 配置
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteChannelId(c.id)}
                        className="text-slate-500 hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={14} /> 删除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DataTableFooter
            total={sortedChannels.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}



      {/* 抽屉：单模型实时调用明细 */}
      {inspectModelId && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setInspectModelId(null)} />
          <div className="relative w-full max-w-2xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 font-mono">{inspectModelId} · 调用明细</h3>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  共 {inspectModelTasks.length} 条全链路调用记录
                </div>
              </div>
              <div className="flex items-center gap-2">
                {(() => {
                  const targetModel = db.models.find((m) => m.id === inspectModelId);
                  if (!targetModel) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setInspectModelId(null);
                        handleLaunchModelEval(targetModel);
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <ClipboardCheck size={13} /> 发起评测
                    </button>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => setInspectModelId(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs">
              {inspectModelTasks.length === 0 ? (
                <div className="py-12 text-center text-slate-400">该模型暂无历史调用记录</div>
              ) : (
                inspectModelTasks.map((t) => (
                  <div key={t.id} className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900">{t.id}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[11px] ${
                            t.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : t.status === 'failed'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          {t.status === 'completed' ? '成功' : t.status === 'failed' ? '失败' : '进行中'}
                        </span>
                        <span className="text-slate-500">{t.businessLine} · {t.appName}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">{t.createTime}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-600 tabular-nums">
                      <span>耗时 {t.durationMs ?? '--'}ms</span>
                      <span>Tokens {t.estimatedTokens ?? 0}</span>
                      <span>积分 {t.estimatedCredits ?? 0}</span>
                      {t.trace?.channelName && <span>渠道 {t.trace.channelName}</span>}
                      {t.trace?.endpoint && <span>接口 {t.trace.endpoint}</span>}
                    </div>
                    {t.inputSummary && (
                      <div className="bg-slate-50 rounded p-2 text-slate-700 break-all">
                        输入：{t.inputSummary}
                      </div>
                    )}
                    {t.outputSummary && (
                      <div className="bg-blue-50/40 rounded p-2 text-slate-700 break-all">
                        输出：{t.outputSummary}
                      </div>
                    )}
                    {t.errorCode && (
                      <div className="bg-red-50 rounded p-2 text-red-700 font-mono">
                        {t.errorCode} · {t.errorMessage}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 抽屉：模型参数编辑 */}
      {modelDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setModelDrawerOpen(false)} />
          <div className="relative w-full max-w-[600px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <ProviderIcon provider={modelForm.provider} size={18} />
                <h3 className="text-sm font-semibold text-slate-900 truncate">
                  {isEditingModel ? `编辑模型配置 · ${modelForm.id}` : '新增底层模型'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModelDrawerOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-sm">
              {/* 从渠道一键拉取当前模型基础信息 */}
              {db.channels.length > 0 && (
                <div className="rounded-lg border border-blue-200/80 bg-blue-50/50 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-blue-900 inline-flex items-center gap-1.5">
                      <CloudDownload size={14} className="text-blue-600" />
                      从供应商渠道拉取该模型基础信息
                    </span>
                    {modelForm.metadataSync && (
                      <span className="text-[10px] text-blue-700 font-mono">
                        上次同步：{modelForm.metadataSync.channelName}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={singleSyncChannelId}
                      onChange={(e) => setSingleSyncChannelId(Number(e.target.value))}
                      className="flex-1 h-8 px-2.5 text-xs bg-white border border-blue-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-600"
                    >
                      {sortedChannels.map((c) => (
                        <option key={c.id} value={c.id}>
                          #{c.id} {c.name}（{c.provider}）
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={singleSyncing}
                      onClick={() => void handlePullSingleModelMetadata()}
                      className="h-8 px-3 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-md inline-flex items-center gap-1 shrink-0 disabled:opacity-50 cursor-pointer"
                    >
                      <CloudDownload size={13} />
                      {singleSyncing ? '拉取中...' : '拉取并填充'}
                    </button>
                  </div>
                  {modelForm.metadataSync && (
                    <div className="text-[11px] text-blue-800/80">
                      当前配置曾于 <span className="font-mono">{modelForm.metadataSync.syncedAt}</span> 由渠道「
                      <strong>{modelForm.metadataSync.channelName}</strong>」同步，拉取后您仍可手动覆盖任意字段。
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  <span className="text-red-500 mr-1">*</span>模型 ID（上游请求 model 字段）
                </label>
                <input
                  disabled={isEditingModel}
                  value={modelForm.id}
                  onChange={(e) => setModelForm({ ...modelForm, id: e.target.value })}
                  placeholder="例如：gpt-4o / claude-3-7-sonnet / qwen2.5-72b-instruct"
                  className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                />
                {modelErrors.id && <p className="text-xs text-red-600 mt-1">{modelErrors.id}</p>}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">模型提供商</label>
                  <div className="flex items-center gap-2">
                    <ProviderIcon provider={modelForm.provider} size={20} />
                    <select
                      value={modelForm.provider}
                      onChange={(e) => setModelForm({ ...modelForm, provider: e.target.value })}
                      className="flex-1 h-9 px-2.5 text-sm bg-white border border-slate-200 rounded-lg"
                    >
                      {PROVIDERS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">模型类型</label>
                  <select
                    value={modelForm.type}
                    onChange={(e) => handleModelTypeChange(e.target.value as ModelType)}
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    {MODEL_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 必填项：模型是否开源（默认闭源） */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  <span className="text-red-500 mr-1">*</span>模型是否开源（用于模型部署、微调训练等下级准入校验）
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setModelForm({ ...modelForm, isOpenSource: false })}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      !modelForm.isOpenSource
                        ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold">闭源模型（默认）</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">仅支持 API 渠道调用，不可私有化部署或微调</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModelForm({ ...modelForm, isOpenSource: true })}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      modelForm.isOpenSource
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold">开源模型</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">允许权重拉取、私有算力部署与 LoRA/SFT 训练</div>
                  </button>
                </div>
                {modelErrors.isOpenSource && <p className="text-xs text-red-600 mt-1">{modelErrors.isOpenSource}</p>}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">模型展示别名</label>
                  <input
                    value={modelForm.alias}
                    onChange={(e) => setModelForm({ ...modelForm, alias: e.target.value })}
                    className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">计费规则说明</label>
                  <input
                    value={modelForm.costRule}
                    onChange={(e) => setModelForm({ ...modelForm, costRule: e.target.value })}
                    className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {/* 规格参数 */}
              {modelForm.type === '语言模型' && (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      <span className="text-red-500 mr-1">*</span>最大上下文
                    </label>
                    <input
                      type="number"
                      value={modelForm.maxContext}
                      onChange={(e) => setModelForm({ ...modelForm, maxContext: Number(e.target.value) })}
                      className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                    />
                    {modelErrors.maxContext && <p className="text-xs text-red-600 mt-1">{modelErrors.maxContext}</p>}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      <span className="text-red-500 mr-1">*</span>最大响应 Tokens
                    </label>
                    <input
                      type="number"
                      value={modelForm.maxResponseTokens}
                      onChange={(e) => setModelForm({ ...modelForm, maxResponseTokens: Number(e.target.value) })}
                      className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                    />
                    {modelErrors.maxResponseTokens && (
                      <p className="text-xs text-red-600 mt-1">{modelErrors.maxResponseTokens}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">最大温度上限</label>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={2}
                      value={modelForm.maxTemperature}
                      onChange={(e) => setModelForm({ ...modelForm, maxTemperature: Number(e.target.value) })}
                      className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
              )}

              {modelForm.type !== '语言模型' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    <span className="text-red-500 mr-1">*</span>
                    {modelForm.type === '向量模型' ? '最大输入 Tokens' : '最大提示词 / 文本长度（字符数）'}
                  </label>
                  <input
                    type="number"
                    value={modelForm.maxContext}
                    onChange={(e) => setModelForm({ ...modelForm, maxContext: Number(e.target.value) })}
                    className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                  {modelErrors.maxContext && <p className="text-xs text-red-600 mt-1">{modelErrors.maxContext}</p>}
                </div>
              )}

              {/* 结构化模型能力（输入模态 / 输出模态 / 高级特性） */}
              <div className="border border-slate-200 rounded-lg p-3.5 space-y-3 bg-slate-50/40">
                <div className="text-xs font-semibold text-slate-800">模型功能与多模态能力声明</div>
                <div className="space-y-1.5">
                  <div className="text-[11px] text-slate-500">支持输入模态</div>
                  <div className="flex flex-wrap gap-1.5">
                    {INPUT_MODALITY_OPTIONS.map((opt) => {
                      const active = (modelForm.capabilities?.inputModalities || ['text']).includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => toggleInputModality(opt.id)}
                          className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                            active
                              ? 'bg-blue-600 border-blue-600 text-white font-medium'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-slate-500">支持输出模态</div>
                  <div className="flex flex-wrap gap-1.5">
                    {OUTPUT_MODALITY_OPTIONS.map((opt) => {
                      const active = (modelForm.capabilities?.outputModalities || ['text']).includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => toggleOutputModality(opt.id)}
                          className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                            active
                              ? 'bg-indigo-600 border-indigo-600 text-white font-medium'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {modelForm.type === '语言模型' && (
                  <div className="space-y-1.5 pt-1 border-t border-slate-200/70">
                    <div className="text-[11px] text-slate-500">高级推理特性</div>
                    <div className="flex flex-wrap gap-1.5">
                      {CAPABILITY_FEATURE_OPTIONS.map((opt) => {
                        const active = Boolean(modelForm.capabilities?.[opt.key]);
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => toggleCapabilityFeature(opt.key)}
                            className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                              active
                                ? 'bg-slate-900 border-slate-900 text-white font-medium'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 可折叠模型调用超参数编辑器 */}
              <ModelHyperparamEditor
                modelType={modelForm.type}
                enabled={modelForm.hyperparametersEnabled !== false}
                items={modelForm.hyperparameters || []}
                onChangeEnabled={(nextEnabled) =>
                  setModelForm((prev) => ({ ...prev, hyperparametersEnabled: nextEnabled }))
                }
                onChangeItems={(nextItems) =>
                  setModelForm((prev) => ({ ...prev, hyperparameters: nextItems }))
                }
              />

              {modelForm.type === '语言模型' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">默认系统提示词 (System Prompt)</label>
                  <textarea
                    rows={3}
                    value={modelForm.defaultSystemPrompt}
                    onChange={(e) => setModelForm({ ...modelForm, defaultSystemPrompt: e.target.value })}
                    placeholder="可选，调用该底层语言模型时附带的默认系统设定"
                    className="w-full p-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModelDrawerOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveModel}
                className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
              >
                保存模型配置
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 抽屉：渠道配置 */}
      {channelDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setChannelDrawerOpen(false)} />
          <div className="relative w-full max-w-[560px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingChannelId ? `编辑模型渠道 #${editingChannelId}` : '新增模型渠道'}
              </h3>
              <button
                type="button"
                onClick={() => setChannelDrawerOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    <span className="text-red-500 mr-1">*</span>渠道名称
                  </label>
                  <input
                    value={channelForm.name}
                    onChange={(e) => setChannelForm({ ...channelForm, name: e.target.value })}
                    placeholder="如：OpenRouter 聚合主干"
                    className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg"
                  />
                  {channelErrors.name && <p className="text-xs text-red-600 mt-1">{channelErrors.name}</p>}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">厂商</label>
                  <select
                    value={channelForm.provider}
                    onChange={(e) => setChannelForm({ ...channelForm, provider: e.target.value })}
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    {PROVIDERS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">渠道状态</label>
                  <select
                    value={channelForm.status}
                    onChange={(e) => setChannelForm({ ...channelForm, status: e.target.value as any })}
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="enabled">启用</option>
                    <option value="disabled">停用</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">调度优先级 (1~99)</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={channelForm.priority}
                    onChange={(e) => setChannelForm({ ...channelForm, priority: Number(e.target.value) || 1 })}
                    className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/50 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    <span className="text-red-500 mr-1">*</span>挂载模型 ({channelForm.models.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setChannelForm({ ...channelForm, models: [] })}
                    className="text-xs text-red-600 hover:underline"
                  >
                    清空挂载
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto bg-white p-2.5 rounded-md border border-slate-200">
                  {db.models.map((m) => {
                    const checked = channelForm.models.includes(m.id);
                    return (
                      <label
                        key={m.id}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded text-xs cursor-pointer ${
                          checked ? 'bg-blue-50 text-blue-800' : 'hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setChannelForm({
                              ...channelForm,
                              models: checked
                                ? channelForm.models.filter((x) => x !== m.id)
                                : [...channelForm.models, m.id],
                            })
                          }
                          className="accent-blue-600"
                        />
                        <ProviderIcon provider={m.provider} size={14} />
                        <span className="font-mono truncate">{m.id}</span>
                      </label>
                    );
                  })}
                </div>
                {channelErrors.models && <p className="text-xs text-red-600">{channelErrors.models}</p>}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  <span className="text-red-500 mr-1">*</span>代理地址 (Proxy Base URL)
                </label>
                <input
                  value={channelForm.proxyUrl}
                  onChange={(e) => setChannelForm({ ...channelForm, proxyUrl: e.target.value })}
                  placeholder="https://openrouter.ai/api/v1"
                  className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg"
                />
                {channelErrors.proxyUrl && <p className="text-xs text-red-600 mt-1">{channelErrors.proxyUrl}</p>}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  API 密钥（仅安全掩码展示，留空则保留原密钥）
                </label>
                <input
                  type="password"
                  value={channelForm.rawApiKey}
                  onChange={(e) => setChannelForm({ ...channelForm, rawApiKey: e.target.value })}
                  placeholder={channelForm.apiKeyMasked || '输入上游渠道 API Key'}
                  className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  {runtimeMode === 'production'
                    ? '密钥将与渠道配置同步原子落盘至服务端加密密钥库，不会暴露在前端状态中。'
                    : 'Demo 模式下密钥仅保存在当前浏览器本地隔离存储，用于优先发起真实上游调用。'}
                </p>
              </div>
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              {editingChannelId ? (
                <button
                  type="button"
                  onClick={() => {
                    const existing = db.channels.find((c) => c.id === editingChannelId);
                    if (existing) {
                      setChannelDrawerOpen(false);
                      setSyncModalChannel(existing);
                    }
                  }}
                  className="px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CloudDownload size={13} />
                  拉取模型基础信息
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setChannelDrawerOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={savingChannel}
                  onClick={() => void handleSaveChannel()}
                  className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {savingChannel ? '保存中...' : '保存渠道'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 渠道批量拉取模型基础信息弹窗 */}
      {syncModalChannel && (
        <ModelMetadataSyncModal
          db={db}
          channel={syncModalChannel}
          existingModels={normalizedModels}
          runtimeMode={runtimeMode}
          onApplySyncedModels={handleApplyChannelBatchSync}
          onClose={() => setSyncModalChannel(null)}
        />
      )}

      {/* 模型配置变更影响下级固定引用二次确认弹窗 */}
      {pendingModelImpact && (
        <div className="fixed inset-0 z-[80] bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <h4 className="text-sm font-semibold text-slate-900">
                本次修改将实时影响 {pendingModelImpact.impact.fixedReferences.length} 项下级配置
              </h4>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 max-h-[65vh] overflow-y-auto">
              <p className="leading-relaxed">
                模型 <span className="font-mono font-semibold text-slate-900">{pendingModelImpact.candidate.id}</span> 的以下变更将实时同步至下级新旧固定引用；历史调用与日志快照保持不变：
              </p>
              <div className="border border-amber-200 rounded-lg bg-amber-50/40 p-3 space-y-1.5">
                {pendingModelImpact.impact.disabledCapabilities.length > 0 && (
                  <div className="text-red-700">
                    停用能力：{pendingModelImpact.impact.disabledCapabilities.map((c) => c.label).join('、')}
                  </div>
                )}
                {pendingModelImpact.impact.removedOrDisabledParams.length > 0 && (
                  <div className="text-red-700">
                    停用/删除超参：{pendingModelImpact.impact.removedOrDisabledParams.map((p) => p.label).join('、')}（将清理下级参数配置与历史值）
                  </div>
                )}
                {pendingModelImpact.impact.lockedParams.length > 0 && (
                  <div className="text-amber-800">
                    锁定下游编辑：{pendingModelImpact.impact.lockedParams.map((p) => p.label).join('、')}（下游将转为只读并强制使用模型最新值）
                  </div>
                )}
                {pendingModelImpact.impact.valueChangedParams.length > 0 && (
                  <div className="text-blue-700">
                    更新默认值：{pendingModelImpact.impact.valueChangedParams.map((p) => p.label).join('、')}（下级将立即同步为最新默认值）
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-700">受影响的下级固定引用：</div>
                <div className="flex flex-wrap gap-1.5">
                  {pendingModelImpact.impact.fixedReferences.map((ref) => (
                    <span
                      key={`${ref.kind}_${ref.id}`}
                      className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] text-slate-700"
                    >
                      {ref.kindLabel} · {ref.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingModelImpact(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                返回修改
              </button>
              <button
                type="button"
                onClick={handleConfirmPendingModelImpact}
                className="px-4 py-1.5 text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                确认保存并同步
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 单模型同步冲突二次确认弹窗 */}
      {pendingSingleSync && (
        <div className="fixed inset-0 z-[75] bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <h4 className="text-sm font-semibold text-slate-900">确认覆盖已有渠道同步信息？</h4>
            </div>
            <div className="p-5 space-y-2.5 text-xs text-slate-600 leading-relaxed">
              <p>
                模型 <span className="font-mono font-semibold text-slate-900">{pendingSingleSync.conflict.modelId}</span> 此前已通过渠道
                <strong className="text-amber-700">「{pendingSingleSync.conflict.previousChannelName}」</strong>
                同步过基础信息（同步时间：<span className="font-mono">{pendingSingleSync.conflict.previousSyncedAt}</span>）。
              </p>
              <p>
                是否确认使用当前渠道 <strong className="text-blue-700">「{pendingSingleSync.channel.name}」</strong> 拉取的结果覆盖现有基础信息与调用超参数？覆盖后您仍可手动调整任意字段。
              </p>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSingleSync(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  applySingleRemoteMetadata(pendingSingleSync.remote, pendingSingleSync.channel);
                  setPendingSingleSync(null);
                }}
                className="px-4 py-1.5 text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                确认覆盖填充
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={deleteModelId !== null}
        title="删除底层模型"
        description={`确定从模型库删除「${deleteModelId}」吗？相关渠道挂载记录也将同步移除。`}
        onCancel={() => setDeleteModelId(null)}
        onConfirm={() => {
          if (deleteModelId) {
            deleteModel(deleteModelId);
            toast.success('模型配置已删除');
          }
          setDeleteModelId(null);
        }}
      />

      <ConfirmModal
        open={deleteChannelId !== null}
        title="删除供应渠道"
        description="确定删除该模型渠道吗？删除后该通道将不再参与路由调度。"
        onCancel={() => setDeleteChannelId(null)}
        onConfirm={() => {
          if (deleteChannelId !== null) {
            deleteChannel(deleteChannelId);
            toast.success('模型渠道已删除');
          }
          setDeleteChannelId(null);
        }}
      />
    </div>
  );
}
