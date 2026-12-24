import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { ModelConfig, ModelProviderChannel, PlatformDatabase } from '../../types/platform';
import { fetchChannelModelMetadata, type RuntimeMode } from '../../services/dataAdapter';
import {
  applySyncedMetadataToModel,
  detectMetadataSyncConflict,
  type DiscoveredRemoteModelMetadata,
  type MetadataSyncConflict,
} from '../../utils/modelConfigRegistry';
import {
  analyzeFixedDownstreamImpact,
  type ModelGovernanceImpact,
} from '../../utils/modelGovernance';
import { ProviderIcon } from './ProviderIcon';
import { formatDateTime } from '../../utils/formatDate';

interface Props {
  db?: PlatformDatabase;
  channel: ModelProviderChannel;
  existingModels: ModelConfig[];
  runtimeMode: RuntimeMode;
  onApplySyncedModels: (
    syncedModels: ModelConfig[],
    bindNewModelIdsToChannel: string[]
  ) => void;
  onClose: () => void;
}

export function ModelMetadataSyncModal({
  db,
  channel,
  existingModels,
  runtimeMode,
  onApplySyncedModels,
  onClose,
}: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<'remote_api' | 'catalog_fallback'>('remote_api');
  const [fallbackReason, setFallbackReason] = useState<string | undefined>(undefined);
  const [discovered, setDiscovered] = useState<DiscoveredRemoteModelMetadata[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [confirmPayload, setConfirmPayload] = useState<{
    conflicts: MetadataSyncConflict[];
    impacts: ModelGovernanceImpact[];
  } | null>(null);

  const existingMap = useMemo(() => {
    const map = new Map<string, ModelConfig>();
    for (const m of existingModels) {
      map.set(m.id.toLowerCase(), m);
    }
    return map;
  }, [existingModels]);

  const loadCatalog = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchChannelModelMetadata(runtimeMode, channel);
      if (!res.ok) {
        setError(res.error || '无法拉取渠道模型目录');
        setDiscovered([]);
        return;
      }
      setDiscovered(res.models);
      setSource(res.source);
      setFallbackReason(res.fallbackReason);

      // 默认勾选与该渠道已挂载模型或平台已有模型匹配的项
      const channelModelSet = new Set(channel.models.map((id) => id.toLowerCase()));
      const initialSelected = new Set<string>();
      for (const item of res.models) {
        const lower = item.id.toLowerCase();
        if (channelModelSet.has(lower) || existingMap.has(lower)) {
          initialSelected.add(item.id);
        }
      }
      setSelectedIds(initialSelected);
    } catch (err) {
      setError(err instanceof Error ? err.message : '拉取模型信息异常');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, [channel.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return discovered;
    return discovered.filter(
      (item) =>
        item.id.toLowerCase().includes(q) ||
        item.alias.toLowerCase().includes(q) ||
        item.provider.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q)
    );
  }, [discovered, search]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const allSelected = filtered.length > 0 && filtered.every((f) => selectedIds.has(f.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const f of filtered) {
        if (allSelected) next.delete(f.id);
        else next.add(f.id);
      }
      return next;
    });
  };

  const executeApply = () => {
    const now = formatDateTime();
    const chosen = discovered.filter((d) => selectedIds.has(d.id));
    const syncedList: ModelConfig[] = [];
    const bindIds: string[] = [];

    for (const remote of chosen) {
      const existing = existingMap.get(remote.id.toLowerCase());
      const nextModel = applySyncedMetadataToModel(
        existing,
        remote,
        { id: channel.id, name: channel.name, provider: channel.provider },
        now
      );
      syncedList.push(nextModel);
      bindIds.push(nextModel.id);
    }

    onApplySyncedModels(syncedList, bindIds);
    toast.success(`已从渠道「${channel.name}」拉取并同步 ${syncedList.length} 个模型配置，下游新旧数据已实时生效`);
    setConfirmPayload(null);
    onClose();
  };

  const handleRequestApply = () => {
    if (selectedIds.size === 0) {
      toast.error('请至少选择一个需要同步的模型');
      return;
    }
    const now = formatDateTime();
    const conflicts: MetadataSyncConflict[] = [];
    const impacts: ModelGovernanceImpact[] = [];
    for (const remote of discovered) {
      if (!selectedIds.has(remote.id)) continue;
      const existing = existingMap.get(remote.id.toLowerCase());
      const conflict = detectMetadataSyncConflict(existing, channel.id);
      if (conflict.hasConflict) conflicts.push(conflict);
      if (db && existing) {
        const previewNext = applySyncedMetadataToModel(
          existing,
          remote,
          { id: channel.id, name: channel.name, provider: channel.provider },
          now
        );
        const report = analyzeFixedDownstreamImpact(db, existing, previewNext);
        if (report.needsConfirmation) {
          impacts.push(report);
        }
      }
    }
    if (conflicts.length > 0 || impacts.length > 0) {
      setConfirmPayload({ conflicts, impacts });
      return;
    }
    executeApply();
  };

  return (
    <div className="fixed inset-0 z-[65] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* 顶栏 */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ProviderIcon provider={channel.provider} size={20} />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 truncate">
                从渠道拉取模型基础信息 · {channel.name}
              </h3>
              <p className="text-[11px] text-slate-500 font-mono truncate">{channel.proxyUrl}/models</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadCatalog()}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              重新探测
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 内容区 */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3.5 text-xs">
          {source === 'catalog_fallback' && fallbackReason && (
            <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
              <span>{fallbackReason}</span>
            </div>
          )}

          {error && (
            <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-700 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">渠道模型目录拉取失败</div>
                <div className="mt-0.5">{error}</div>
              </div>
            </div>
          )}

          {!loading && discovered.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="搜索模型 ID、提供商或类型..."
                    className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    className="text-blue-600 hover:underline font-medium cursor-pointer"
                  >
                    {filtered.length > 0 && filtered.every((f) => selectedIds.has(f.id))
                      ? '取消全选当前列表'
                      : '全选当前列表'}
                  </button>
                  <span className="text-slate-500 tabular-nums">
                    已选 <strong className="text-slate-900">{selectedIds.size}</strong> / {discovered.length}
                  </span>
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden">
                {filtered.map((item) => {
                  const existing = existingMap.get(item.id.toLowerCase());
                  const checked = selectedIds.has(item.id);
                  const prevSync = existing?.metadataSync;
                  return (
                    <label
                      key={item.id}
                      className={`px-3.5 py-2.5 flex items-start gap-3 cursor-pointer transition-colors ${
                        checked ? 'bg-blue-50/50' : 'bg-white hover:bg-slate-50/80'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(item.id)}
                        className="mt-1 accent-blue-600"
                      />
                      <ProviderIcon provider={item.provider} size={18} className="mt-0.5" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900">{item.id}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                            {item.type}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              item.isOpenSource
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {item.isOpenSource ? '开源' : '闭源'}
                          </span>
                          {prevSync ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px]">
                              曾由「{prevSync.channelName}」同步
                            </span>
                          ) : existing ? (
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px]">
                              平台已配置（将覆盖基础信息）
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px]">
                              新发现模型（将自动新增）
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          <span>别名：{item.alias}</span>
                          <span className="font-mono tabular-nums">
                            上下文 {item.maxContext >= 1000 ? `${Math.round(item.maxContext / 1000)}K` : item.maxContext}
                            {item.maxResponseTokens > 0 ? ` / 输出 ${item.maxResponseTokens}` : ''}
                          </span>
                          <span>
                            输入：{item.capabilities.inputModalities.join('/')} → 输出：{item.capabilities.outputModalities.join('/')}
                          </span>
                          <span>推荐超参：{item.hyperparameters.length} 项</span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </>
          )}

          {loading && (
            <div className="py-12 text-center text-slate-500">
              正在从渠道「{channel.name}」探测并解析模型基础信息...
            </div>
          )}
        </div>

        {/* 底部操作 */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            同步将覆盖模型类型、上下文规格、开源属性、输入输出能力及推荐调用超参数；同步后仍可在「模型配置」随时手动修改。
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={loading || selectedIds.size === 0}
              onClick={handleRequestApply}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <CloudDownload className="w-3.5 h-3.5" />
              拉取并同步 ({selectedIds.size})
            </button>
          </div>
        </div>
      </div>

      {/* 二次确认弹窗：渠道同步冲突 + 下级固定引用影响清单 */}
      {confirmPayload && (
        <div className="fixed inset-0 z-[75] bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <h4 className="text-sm font-semibold text-slate-900">
                {confirmPayload.impacts.length > 0
                  ? '覆盖将影响下级已绑定数据，确认继续？'
                  : '确认覆盖已同步的模型基础信息？'}
              </h4>
            </div>
            <div className="p-5 space-y-3.5 text-xs text-slate-600 max-h-[65vh] overflow-y-auto">
              {confirmPayload.impacts.length > 0 && (
                <div className="space-y-2">
                  <p className="leading-relaxed">
                    本次覆盖将对下级固定引用（AI 能力、应用、知识库及运行中评测）实时生效；历史调用记录中的模型快照不受影响：
                  </p>
                  <div className="border border-amber-200 rounded-lg divide-y divide-amber-100 bg-amber-50/40">
                    {confirmPayload.impacts.map((imp) => (
                      <div key={imp.modelId} className="px-3.5 py-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-slate-900">{imp.modelId}</span>
                          <span className="text-[11px] font-medium text-amber-800">
                            涉及 {imp.fixedReferences.length} 项下级固定引用
                          </span>
                        </div>
                        {imp.disabledCapabilities.length > 0 && (
                          <div className="text-[11px] text-red-700">
                            移除/停用能力：{imp.disabledCapabilities.map((c) => c.label).join('、')}
                          </div>
                        )}
                        {imp.removedOrDisabledParams.length > 0 && (
                          <div className="text-[11px] text-red-700">
                            移除/停用超参：{imp.removedOrDisabledParams.map((p) => p.label).join('、')}（将清理下级参数配置）
                          </div>
                        )}
                        {imp.lockedParams.length > 0 && (
                          <div className="text-[11px] text-amber-800">
                            锁定下游编辑：{imp.lockedParams.map((p) => p.label).join('、')}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {imp.fixedReferences.slice(0, 6).map((ref) => (
                            <span
                              key={`${ref.kind}_${ref.id}`}
                              className="px-1.5 py-0.5 rounded bg-white border border-amber-200 text-[10px] text-slate-700"
                            >
                              {ref.kindLabel} · {ref.name}
                            </span>
                          ))}
                          {imp.fixedReferences.length > 6 && (
                            <span className="text-[10px] text-slate-500">
                              +{imp.fixedReferences.length - 6} 项
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {confirmPayload.conflicts.length > 0 && (
                <div className="space-y-2">
                  <p className="leading-relaxed">
                    以下 <strong className="text-slate-900">{confirmPayload.conflicts.length}</strong> 个模型此前已通过其他/历史渠道拉取过基础信息，继续操作将使用渠道
                    <strong className="text-blue-700">「{channel.name}」</strong>覆盖：
                  </p>
                  <div className="max-h-36 overflow-y-auto border border-amber-200 rounded-lg divide-y divide-amber-100 bg-amber-50/40">
                    {confirmPayload.conflicts.map((c) => (
                      <div key={c.modelId} className="px-3 py-2 flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900">{c.modelId}</span>
                        <span className="text-[11px] text-amber-800 text-right">
                          上次同步自「<strong>{c.previousChannelName}</strong>」
                          <span className="block text-[10px] text-amber-700/80 font-mono">{c.previousSyncedAt}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPayload(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={executeApply}
                className="px-4 py-1.5 text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                确认覆盖并实时生效
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
