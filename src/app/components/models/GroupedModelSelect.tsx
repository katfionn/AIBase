import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Search } from 'lucide-react';
import type {
  ModelConfig,
  ModelDeployment,
  ModelProviderChannel,
} from '../../types/platform';
import {
  getModelReadiness,
  normalizeModelConfig,
} from '../../utils/modelConfigRegistry';
import { ProviderIcon } from './ProviderIcon';

interface Props {
  value: string;
  onChange: (modelId: string) => void;
  models: ModelConfig[];
  channels: ModelProviderChannel[];
  deployments?: ModelDeployment[];
  /** 可选自定义过滤（如：按模态、仅开源模型、仅向量模型等） */
  filterFn?: (model: ModelConfig) => boolean;
  /** 可选禁用判断（允许展示但标注不可选原因，例如闭源模型在训练/部署场景中） */
  disabledReasonFn?: (model: ModelConfig) => string | null;
  placeholder?: string;
  emptyText?: string;
  allowEmpty?: boolean;
  emptyOptionLabel?: string;
  disabled?: boolean;
  className?: string;
}

interface ChannelBlock {
  key: string;
  title: string;
  subtitle?: string;
  provider?: string;
  channelStatus?: 'enabled' | 'disabled';
  hasApiKey?: boolean;
  models: ModelConfig[];
}

/**
 * 跨模块统一基础模型选择器：
 * - 触发器与选项中，每个模型名称前展示对应提供商图标 (ProviderIcon)；
 * - 下拉列表按「模型渠道」切分为独立内容块（每一个内容块显示一个模型渠道的模型），未绑定渠道的模型单独归入末尾内容块；
 * - 实时透出前置链路状态（已就绪 / 缺密钥 / 未绑定渠道 / 已停用）与开源/闭源标识，避免下级功能直到运行时才报错。
 */
export function GroupedModelSelect({
  value,
  onChange,
  models,
  channels,
  deployments = [],
  filterFn,
  disabledReasonFn,
  placeholder = '选择基础模型',
  emptyText = '暂无可选模型',
  allowEmpty = false,
  emptyOptionLabel = '不使用',
  disabled = false,
  className = '',
}: Props) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const [search, setSearch] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    if (rootRef.current && typeof window !== 'undefined') {
      const rect = rootRef.current.getBoundingClientRect();
      setAlignRight(rect.left + 320 > window.innerWidth - 16);
    }
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const normalizedModels = useMemo(
    () => models.map((m) => normalizeModelConfig(m)),
    [models]
  );

  const eligibleModels = useMemo(
    () => (filterFn ? normalizedModels.filter(filterFn) : normalizedModels),
    [normalizedModels, filterFn]
  );

  const selectedModel = useMemo(
    () => normalizedModels.find((m) => m.id === value) || null,
    [normalizedModels, value]
  );

  const selectedReadiness = useMemo(
    () => (selectedModel ? getModelReadiness(selectedModel, channels, deployments) : null),
    [selectedModel, channels, deployments]
  );

  const channelBlocks = useMemo<ChannelBlock[]>(() => {
    const q = search.trim().toLowerCase();
    const matched = eligibleModels.filter((m) => {
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.alias.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        m.type.toLowerCase().includes(q)
      );
    });

    const matchedById = new Map<string, ModelConfig>();
    for (const m of matched) {
      matchedById.set(m.id.toLowerCase(), m);
    }

    const sortedChannels = [...channels].sort(
      (a, b) =>
        Number(b.status === 'enabled') - Number(a.status === 'enabled') ||
        b.priority - a.priority ||
        a.id - b.id
    );

    const blocks: ChannelBlock[] = [];
    const boundModelIds = new Set<string>();

    for (const ch of sortedChannels) {
      const chModels: ModelConfig[] = [];
      const seenInChannel = new Set<string>();
      for (const rawMid of ch.models) {
        const lower = rawMid.trim().toLowerCase();
        if (seenInChannel.has(lower)) continue;
        const found = matchedById.get(lower);
        if (found) {
          seenInChannel.add(lower);
          boundModelIds.add(lower);
          chModels.push(found);
        }
      }
      if (chModels.length > 0) {
        blocks.push({
          key: `ch_${ch.id}`,
          title: ch.name,
          subtitle: `#${ch.id} · ${ch.provider} · 优先级 ${ch.priority}`,
          provider: ch.provider,
          channelStatus: ch.status,
          hasApiKey: ch.hasApiKey,
          models: chModels,
        });
      }
    }

    const unbound = matched.filter((m) => !boundModelIds.has(m.id.toLowerCase()));
    if (unbound.length > 0) {
      blocks.push({
        key: 'unbound',
        title: '未绑定供应商渠道',
        subtitle: '需在「模型管理 → 供应商渠道」挂载后方可在线调用',
        models: unbound,
      });
    }

    return blocks;
  }, [eligibleModels, channels, search]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="w-full min-h-[36px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg flex items-center justify-between gap-2 hover:border-slate-300 focus:outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:cursor-not-allowed cursor-pointer text-left"
      >
        {selectedModel ? (
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <ProviderIcon provider={selectedModel.provider} size={16} />
            <span className="font-mono font-medium text-slate-900 truncate">{selectedModel.id}</span>
            <span className="text-slate-500 truncate hidden sm:inline">({selectedModel.alias})</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] shrink-0 ${
                selectedModel.isOpenSource
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              {selectedModel.isOpenSource ? '开源' : '闭源'}
            </span>
            {selectedReadiness && !selectedReadiness.ready && (
              <span
                title={`${selectedReadiness.reason}：${selectedReadiness.suggestion}`}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] shrink-0"
              >
                <AlertTriangle className="w-2.5 h-2.5" />
                未就绪
              </span>
            )}
          </div>
        ) : (
          <span className="text-slate-400 truncate">
            {value ? value : placeholder}
          </span>
        )}
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && !disabled && (
        <div
          className={`absolute ${
            alignRight ? 'right-0' : 'left-0'
          } mt-1.5 z-50 bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden w-[340px] max-w-[calc(100vw-32px)]`}
        >
          <div className="p-2 border-b border-slate-100 bg-slate-50/70">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索模型 ID、别名或提供商..."
                className="w-full h-8 pl-8 pr-3 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-2 space-y-2.5 bg-slate-50/40">
            {allowEmpty && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 rounded-lg border text-left text-xs flex items-center justify-between cursor-pointer ${
                  !value
                    ? 'bg-blue-50 border-blue-200 text-blue-700 font-medium'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span>{emptyOptionLabel}</span>
                {!value && <Check className="w-3.5 h-3.5 text-blue-600" />}
              </button>
            )}

            {channelBlocks.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">{emptyText}</div>
            ) : (
              channelBlocks.map((block) => (
                <div
                  key={block.key}
                  className="rounded-lg border border-slate-200 bg-white overflow-hidden"
                >
                  {/* 渠道内容块顶栏：一个内容块对应一个模型渠道 */}
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {block.provider && <ProviderIcon provider={block.provider} size={14} />}
                      <span className="text-[11px] font-semibold text-slate-800 truncate">
                        {block.title}
                      </span>
                      <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                        ({block.models.length})
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {block.channelStatus === 'disabled' && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px]">
                          渠道已停用
                        </span>
                      )}
                      {block.channelStatus === 'enabled' && block.hasApiKey === false && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200/80 text-[10px]">
                          缺密钥
                        </span>
                      )}
                      {block.channelStatus === 'enabled' && block.hasApiKey === true && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px]">
                          已就绪
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 该渠道下的模型列表 */}
                  <div className="divide-y divide-slate-100">
                    {block.models.map((m) => {
                      const isSelected = m.id === value;
                      const readiness = getModelReadiness(m, channels, deployments);
                      const disabledReason = disabledReasonFn ? disabledReasonFn(m) : null;
                      return (
                        <button
                          key={`${block.key}-${m.id}`}
                          type="button"
                          disabled={Boolean(disabledReason)}
                          onClick={() => {
                            onChange(m.id);
                            setOpen(false);
                          }}
                          className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                            disabledReason
                              ? 'bg-slate-50/70 text-slate-400 cursor-not-allowed'
                              : isSelected
                                ? 'bg-blue-50/80 text-blue-900 cursor-pointer'
                                : 'hover:bg-slate-50 text-slate-800 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <ProviderIcon provider={m.provider} size={16} />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-xs font-medium truncate">{m.id}</span>
                                <span
                                  className={`px-1 py-0.2 rounded text-[10px] ${
                                    m.isOpenSource
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  {m.isOpenSource ? '开源' : '闭源'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {m.alias} · {m.type}
                                {disabledReason && (
                                  <span className="text-amber-700 ml-1.5">（{disabledReason}）</span>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!readiness.ready && !disabledReason && (
                              <span
                                title={readiness.reason}
                                className="w-2 h-2 rounded-full bg-amber-400"
                              />
                            )}
                            {isSelected && <Check className="w-3.5 h-3.5 text-blue-600" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
