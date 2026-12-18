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
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import type { ModelConfig, ModelProviderChannel, ModelType } from '../types/platform';
import { saveChannelSecret, testChannelLatency } from '../services/dataAdapter';
import { DataTableFooter } from '../components/platform/DataTableFooter';
import { ConfirmModal } from '../components/platform/ConfirmModal';
import { formatDateTime } from '../utils/formatDate';
import { inferModalityFromModel } from '../utils/multimodalEvaluation';

const MODEL_TYPES: ModelType[] = ['语言模型', '生图模型', '语音模型', '视频模型', '向量模型'];
const PROVIDERS = ['自建集群', 'OpenAI', 'Anthropic', '火山引擎', '阿里云', '快手可灵', 'Google', 'DeepSeek', 'OpenRouter', 'One-API 聚合'];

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
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // 模型编辑抽屉
  const [modelDrawerOpen, setModelDrawerOpen] = useState(false);
  const [isEditingModel, setIsEditingModel] = useState(false);
  const [modelForm, setModelForm] = useState<ModelConfig>({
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
  });
  const [modelErrors, setModelErrors] = useState<Record<string, string>>({});
  const [deleteModelId, setDeleteModelId] = useState<string | null>(null);

  // 渠道编辑抽屉
  const [channelDrawerOpen, setChannelDrawerOpen] = useState(false);
  const [editingChannelId, setEditingChannelId] = useState<number | null>(null);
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

  const filteredModels = useMemo(() => {
    return db.models.filter((m) => {
      if (activeTab === 'available' && !m.enabled) return false;
      if (providerFilter && m.provider !== providerFilter) return false;
      if (typeFilter && m.type !== typeFilter) return false;
      const q = searchText.trim().toLowerCase();
      if (q && !m.id.toLowerCase().includes(q) && !m.alias.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [db.models, activeTab, providerFilter, typeFilter, searchText]);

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
    setModelForm({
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
    });
    setModelDrawerOpen(true);
  };

  const openEditModel = (m: ModelConfig) => {
    setIsEditingModel(true);
    setModelErrors({});
    setModelForm({ ...m });
    setModelDrawerOpen(true);
  };

  const handleSaveModel = () => {
    const errs: Record<string, string> = {};
    if (!modelForm.id.trim()) errs.id = '请输入模型 ID';
    if (!isEditingModel && db.models.some((m) => m.id === modelForm.id.trim())) {
      errs.id = '模型 ID 已存在';
    }
    if (!modelForm.maxContext || modelForm.maxContext <= 0) errs.maxContext = '请输入有效的最大上下文窗口';
    if (modelForm.type === '语言模型' && (!modelForm.maxResponseTokens || modelForm.maxResponseTokens <= 0)) {
      errs.maxResponseTokens = '语言模型必须填写最大响应 Tokens';
    }
    if (Object.keys(errs).length > 0) {
      setModelErrors(errs);
      return;
    }

    const computedTags: string[] = [];
    if (modelForm.type === '语言模型') {
      if (modelForm.maxContext >= 1000) computedTags.push(`${Math.round(modelForm.maxContext / 1000)}k`);
      if (modelForm.supportsVision) computedTags.push('视觉');
      if (modelForm.supportsTools) computedTags.push('工具调用');
      if (modelForm.supportsJsonMode) computedTags.push('JSON');
    } else if (modelForm.type === '生图模型') {
      computedTags.push('文生图');
      if (modelForm.supportsVision) computedTags.push('图生图');
    } else if (modelForm.type === '语音模型') {
      computedTags.push('多音色', 'HD音频');
    } else if (modelForm.type === '视频模型') {
      computedTags.push('文生视频');
      if (modelForm.supportsVision) computedTags.push('首尾帧');
    } else {
      computedTags.push('向量化');
    }

    upsertModel({
      ...modelForm,
      id: modelForm.id.trim(),
      alias: modelForm.alias.trim() || modelForm.id.trim(),
      maxResponseTokens: modelForm.type === '语言模型' ? modelForm.maxResponseTokens : 0,
      maxTemperature: modelForm.type === '语言模型' ? modelForm.maxTemperature : 1.0,
      supportsTools: modelForm.type === '语言模型' ? modelForm.supportsTools : false,
      supportsJsonMode: modelForm.type === '语言模型' ? modelForm.supportsJsonMode : false,
      defaultSystemPrompt: modelForm.type === '语言模型' ? modelForm.defaultSystemPrompt : '',
      tags: computedTags.length > 0 ? computedTags : modelForm.tags,
    });
    toast.success(isEditingModel ? '模型参数已更新' : '已新增模型配置');
    setModelDrawerOpen(false);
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

  const handleSaveChannel = () => {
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

    upsertChannel({
      id: editingChannelId || undefined,
      name: channelForm.name.trim(),
      provider: channelForm.provider,
      status: channelForm.status,
      priority: channelForm.priority,
      models: channelForm.models,
      proxyUrl: channelForm.proxyUrl.trim(),
      apiKeyMasked: maskKey(channelForm.rawApiKey, channelForm.apiKeyMasked),
      hasApiKey: Boolean(channelForm.rawApiKey.trim() || channelForm.hasApiKey),
    });

    if (channelForm.rawApiKey.trim()) {
      setTimeout(() => {
        void saveChannelSecret(runtimeMode, targetChannelId, channelForm.rawApiKey.trim());
      }, 250);
    }

    toast.success(editingChannelId ? '模型渠道配置已更新' : '新模型渠道已挂载生效');
    setChannelDrawerOpen(false);
  };

  const handlePingChannel = async (ch: ModelProviderChannel) => {
    setTestingChannelId(ch.id);
    try {
      const res = await testChannelLatency(runtimeMode, ch.id);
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
      toast.success(res.message);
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
            {(providerFilter || typeFilter || searchText) && (
              <button
                type="button"
                onClick={() => {
                  setProviderFilter('');
                  setTypeFilter('');
                  setSearchText('');
                  setPage(1);
                }}
                className="h-8 px-2.5 text-xs text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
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
                        <div className="font-mono text-xs font-semibold text-slate-900">{m.id}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{m.alias}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                        <div>{m.provider}</div>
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
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">提供商</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">模型类型</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">核心规格</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">启用状态</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {pagedModels.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-mono text-xs font-semibold text-slate-900">{m.id}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {m.alias}
                        {m.tags.length > 0 && <span className="text-slate-400 ml-2">· {m.tags.join(' / ')}</span>}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-700 whitespace-nowrap">{m.provider}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-700 whitespace-nowrap">{m.type}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatModelSpec(m)}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={m.enabled}
                        onClick={() => {
                          toggleModelEnabled(m.id);
                          toast.success(`${m.id} 已${m.enabled ? '禁用' : '启用'}`);
                        }}
                        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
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
                ))}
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
                      <div className="font-medium text-slate-900">{c.name}</div>
                      <div className="font-mono text-[11px] text-slate-400 truncate max-w-[240px]">{c.proxyUrl}</div>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-700 whitespace-nowrap">{c.provider}</td>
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
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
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
                            className="px-1 py-0.5 text-slate-500 hover:text-blue-600"
                            aria-label="提高优先级"
                          >
                            <ChevronUp size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustChannelPriority(c.id, -1)}
                            className="px-1 py-0.5 text-slate-500 hover:text-blue-600 border-t border-slate-200"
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
                        disabled={testingChannelId === c.id}
                        onClick={() => handlePingChannel(c)}
                        className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <Activity size={13} /> {testingChannelId === c.id ? '探活中...' : '测速'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditChannel(c)}
                        className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1"
                      >
                        <Edit2 size={14} /> 配置
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteChannelId(c.id)}
                        className="text-slate-500 hover:text-red-600 inline-flex items-center gap-1"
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
          <div className="relative w-full max-w-[520px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                {isEditingModel ? `编辑模型参数 · ${modelForm.id}` : '新增底层模型'}
              </h3>
              <button
                type="button"
                onClick={() => setModelDrawerOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-sm">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  <span className="text-red-500 mr-1">*</span>模型 ID（上游请求 model 字段）
                </label>
                <input
                  disabled={isEditingModel}
                  value={modelForm.id}
                  onChange={(e) => setModelForm({ ...modelForm, id: e.target.value })}
                  placeholder="例如：gpt-4o / claude-3-7-sonnet"
                  className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                />
                {modelErrors.id && <p className="text-xs text-red-600 mt-1">{modelErrors.id}</p>}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">模型提供商</label>
                  <select
                    value={modelForm.provider}
                    onChange={(e) => setModelForm({ ...modelForm, provider: e.target.value })}
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    {PROVIDERS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">模型类型</label>
                  <select
                    value={modelForm.type}
                    onChange={(e) => setModelForm({ ...modelForm, type: e.target.value as ModelType })}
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

              {/* 按模型类型严格渲染真实领域参数（杜绝生图/语音/向量模型出现温度或 Function Calling） */}
              {modelForm.type === '语言模型' && (
                <>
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

                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {[
                      { key: 'supportsTools', label: '支持工具调用 (Function Calling)' },
                      { key: 'supportsVision', label: '支持多模态图片识别 (Vision)' },
                      { key: 'supportsJsonMode', label: '支持结构化 JSON 输出模式' },
                    ].map((item) => {
                      const val = (modelForm as any)[item.key] as boolean;
                      return (
                        <div key={item.key} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                          <span className="text-slate-700">{item.label}</span>
                          <button
                            type="button"
                            onClick={() => setModelForm({ ...modelForm, [item.key]: !val })}
                            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                              val ? 'bg-blue-600' : 'bg-slate-300'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                                val ? 'translate-x-[18px]' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">默认系统提示词 (System Prompt)</label>
                    <textarea
                      rows={4}
                      value={modelForm.defaultSystemPrompt}
                      onChange={(e) => setModelForm({ ...modelForm, defaultSystemPrompt: e.target.value })}
                      placeholder="可选，调用该底层语言模型时附带的默认系统设定"
                      className="w-full p-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </>
              )}

              {(modelForm.type === '生图模型' || modelForm.type === '视频模型') && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      <span className="text-red-500 mr-1">*</span>最大提示词长度（字符数）
                    </label>
                    <input
                      type="number"
                      value={modelForm.maxContext}
                      onChange={(e) => setModelForm({ ...modelForm, maxContext: Number(e.target.value) })}
                      className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="border border-slate-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between text-xs">
                    <span className="text-slate-700">
                      {modelForm.type === '生图模型' ? '支持参考图输入（图生图 / 风格参考）' : '支持首尾帧参考图（图生视频 I2V）'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setModelForm({ ...modelForm, supportsVision: !modelForm.supportsVision })}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                        modelForm.supportsVision ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                          modelForm.supportsVision ? 'translate-x-[18px]' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}

              {modelForm.type === '语音模型' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    <span className="text-red-500 mr-1">*</span>单次最大合成文本长度（字符数）
                  </label>
                  <input
                    type="number"
                    value={modelForm.maxContext}
                    onChange={(e) => setModelForm({ ...modelForm, maxContext: Number(e.target.value) })}
                    className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
              )}

              {modelForm.type === '向量模型' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      <span className="text-red-500 mr-1">*</span>最大输入 Tokens
                    </label>
                    <input
                      type="number"
                      value={modelForm.maxContext}
                      onChange={(e) => setModelForm({ ...modelForm, maxContext: Number(e.target.value) })}
                      className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModelDrawerOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveModel}
                className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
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
              </div>
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setChannelDrawerOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveChannel}
                className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                保存渠道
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
