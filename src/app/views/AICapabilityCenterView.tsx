import React, { useMemo, useState } from 'react';
import { Plus, Search, RotateCcw, Edit2, Trash2, X, Lock, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import {
  CAPABILITY_PARAM_SCHEMAS,
  getRequiredParamKeys,
} from '../types/platform';
import type { AICapability, CapabilityCategory, CapabilityParamNode, ModelType, PromptPreset } from '../types/platform';
import { DataTableFooter } from '../components/platform/DataTableFooter';
import { ConfirmModal } from '../components/platform/ConfirmModal';
import { GroupedModelSelect } from '../components/models/GroupedModelSelect';
import { ProviderIcon } from '../components/models/ProviderIcon';
import { getModelReadiness, normalizeModelConfig } from '../utils/modelConfigRegistry';
import {
  getCapabilityParamGovernanceState,
  getParamDisplayLabel,
  listModelDownstreamHyperparams,
} from '../utils/modelGovernance';

const CATEGORY_META: Record<
  CapabilityCategory,
  { title: string; tabLabel: string; prefix: string; modelType: ModelType; idPlaceholder: string }
> = {
  text: {
    title: '文本管理',
    tabLabel: '文本生成',
    prefix: 'text/',
    modelType: '语言模型',
    idPlaceholder: '例如：text/gpt-4o-copywriting',
  },
  img: {
    title: '生图管理',
    tabLabel: '图片生成',
    prefix: 'img/',
    modelType: '生图模型',
    idPlaceholder: '例如：img/seedream-ecommerce',
  },
  audio: {
    title: '音频管理',
    tabLabel: '音频生成',
    prefix: 'audio/',
    modelType: '语音模型',
    idPlaceholder: '例如：audio/openai-tts-hd',
  },
  video: {
    title: '视频管理',
    tabLabel: '视频生成',
    prefix: 'video/',
    modelType: '视频模型',
    idPlaceholder: '例如：video/kling-v2-storyboard',
  },
};

export function AICapabilityCategoryView({ category }: { category: CapabilityCategory }) {
  const { db, upsertCapability, deleteCapability } = usePlatform();
  const meta = CATEGORY_META[category];
  const requiredKeys = useMemo(() => getRequiredParamKeys(category), [category]);
  const paramTree = CAPABILITY_PARAM_SCHEMAS[category];

  // 严格从「模型管理」中筛选对应模态且已启用的真实底模
  const enabledCompatibleModels = useMemo(
    () => db.models.filter((m) => m.type === meta.modelType && m.enabled),
    [db.models, meta.modelType]
  );

  const [queryText, setQueryText] = useState('');
  const [queryProvider, setQueryProvider] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({
    id: '',
    name: '',
    baseModel: '',
    provider: '',
    enabledParams: requiredKeys,
    paramOverrides: {} as NonNullable<AICapability['paramOverrides']>,
    invalidatedNotices: [] as NonNullable<AICapability['invalidatedNotices']>,
    createTime: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<AICapability | null>(null);

  const selectedModelObj = useMemo(
    () => db.models.find((m) => m.id === formData.baseModel) || null,
    [db.models, formData.baseModel]
  );

  const selectedModelReadiness = useMemo(
    () =>
      selectedModelObj
        ? getModelReadiness(selectedModelObj, db.channels, db.deployments || [])
        : null,
    [selectedModelObj, db.channels, db.deployments]
  );

  const rows = useMemo(() => {
    return db.capabilities
      .filter((c) => c.category === category)
      .filter((c) => {
        const q = queryText.trim().toLowerCase();
        if (q && !c.id.toLowerCase().includes(q) && !c.name.toLowerCase().includes(q) && !c.baseModel.toLowerCase().includes(q)) {
          return false;
        }
        if (queryProvider && c.provider !== queryProvider) return false;
        return true;
      });
  }, [db.capabilities, category, queryText, queryProvider]);

  const providers = useMemo(
    () => Array.from(new Set(db.capabilities.filter((c) => c.category === category).map((c) => c.provider))),
    [db.capabilities, category]
  );

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return rows.slice(start, start + pageSize);
  }, [rows, page, pageSize]);

  const openCreate = () => {
    setFormData({
      id: meta.prefix,
      name: '',
      baseModel: '',
      provider: '',
      enabledParams: [...requiredKeys],
      paramOverrides: {},
      invalidatedNotices: [],
      createTime: '',
    });
    setErrors({});
    setIsEditing(false);
    setIsDrawerOpen(true);
  };

  const openEdit = (record: AICapability) => {
    setFormData({
      id: record.id,
      name: record.name,
      baseModel: record.baseModel,
      provider: record.provider,
      enabledParams: Array.from(new Set([...record.enabledParams, ...requiredKeys])),
      paramOverrides: { ...(record.paramOverrides || {}) },
      invalidatedNotices: [...(record.invalidatedNotices || [])],
      createTime: record.createTime,
    });
    setErrors({});
    setIsEditing(true);
    setIsDrawerOpen(true);
  };

  // 树形父子联动：关闭父节点自动关闭全部非必传子孙节点；开启子节点自动开启全部祖先父节点
  const collectDescendantKeys = (nodes: CapabilityParamNode[], targetKey: string): string[] => {
    const result: string[] = [];
    const gatherAll = (list: CapabilityParamNode[]) => {
      for (const n of list) {
        result.push(n.key);
        if (n.children) gatherAll(n.children);
      }
    };
    const findNode = (list: CapabilityParamNode[]): boolean => {
      for (const n of list) {
        if (n.key === targetKey) {
          if (n.children) gatherAll(n.children);
          return true;
        }
        if (n.children && findNode(n.children)) return true;
      }
      return false;
    };
    findNode(nodes);
    return result;
  };

  const toggleParam = (paramKey: string, isRequired?: boolean) => {
    if (isRequired) return;
    const gov = getCapabilityParamGovernanceState(
      selectedModelObj || undefined,
      {
        id: formData.id,
        name: formData.name,
        category,
        baseModel: formData.baseModel,
        provider: formData.provider,
        enabledParams: formData.enabledParams,
        paramOverrides: formData.paramOverrides,
        createTime: formData.createTime,
        updateTime: formData.createTime,
      },
      paramKey
    );
    if (gov.status === 'locked' || gov.status === 'hidden') return;
    setFormData((prev) => {
      const isCurrentlyOn = prev.enabledParams.includes(paramKey);
      const nextSet = new Set(prev.enabledParams);
      const nextOverrides = { ...prev.paramOverrides };
      if (isCurrentlyOn) {
        // 关闭自身及全部非必传子节点
        nextSet.delete(paramKey);
        delete nextOverrides[paramKey];
        const descendants = collectDescendantKeys(paramTree, paramKey);
        for (const dk of descendants) {
          if (!requiredKeys.includes(dk)) {
            nextSet.delete(dk);
            delete nextOverrides[dk];
          }
        }
      } else {
        // 开启自身及全部祖先父节点，并按当前模型默认值初始化（规则 5 / 场景二）
        const parts = paramKey.split('.');
        for (let i = 1; i <= parts.length; i += 1) {
          nextSet.add(parts.slice(0, i).join('.'));
        }
        if (gov.modelDefaultValue !== undefined && gov.modelDefaultValue !== null) {
          nextOverrides[paramKey] = {
            value: gov.modelDefaultValue as string | number | boolean | string[],
            updatedAt: new Date().toISOString(),
            syncedModelVersion: gov.modelItem?.valueVersion ?? 1,
          };
        }
      }
      for (const rk of requiredKeys) nextSet.add(rk);
      return { ...prev, enabledParams: Array.from(nextSet), paramOverrides: nextOverrides };
    });
  };

  const handleSubmit = () => {
    const errs: Record<string, string> = {};
    const cleanId = formData.id.trim();
    if (!formData.name.trim()) errs.name = '请输入 AI 能力名称';
    if (!cleanId || cleanId === meta.prefix) {
      errs.id = `请输入符合规范的能力 ID，需以 ${meta.prefix} 开头`;
    } else if (!cleanId.startsWith(meta.prefix)) {
      errs.id = `该分类能力 ID 必须以 ${meta.prefix} 为前缀`;
    } else if (!/^[a-z0-9/_.-]+$/.test(cleanId)) {
      errs.id = '能力 ID 仅支持小写字母、数字、斜杠、横线与下划线（参考 OpenRouter 规范）';
    } else if (!isEditing && db.capabilities.some((c) => c.id === cleanId)) {
      errs.id = '该 AI 能力 ID 已存在，请更换唯一标识';
    }

    if (!formData.baseModel) errs.baseModel = `请从模型管理中选择一个${meta.modelType}底模`;

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    const hadInvalidated = formData.invalidatedNotices.length > 0;
    const invalidatedSummary = formData.invalidatedNotices
      .map((n) => `「${n.label}」`)
      .slice(0, 3)
      .join('、');

    upsertCapability({
      id: cleanId,
      name: formData.name.trim(),
      category,
      baseModel: formData.baseModel,
      provider: formData.provider,
      enabledParams: Array.from(new Set([...formData.enabledParams, ...requiredKeys])),
      paramOverrides: formData.paramOverrides,
      invalidatedNotices: [],
      createTime: isEditing ? formData.createTime : undefined,
    });
    if (hadInvalidated) {
      toast.success(`${invalidatedSummary}等参数已失效并清理，能力配置已更新`);
    } else {
      toast.success(isEditing ? '能力配置已更新' : '已新增 AI 能力');
    }
    setIsDrawerOpen(false);
  };

  const countReferencedApps = (capId: string) => {
    return (
      db.simpleApps.filter((a) => a.capability === capId).length +
      db.chatApps.filter((a) => a.capabilityId === capId).length
    );
  };

  const draftCapForGov = useMemo<AICapability>(
    () => ({
      id: formData.id,
      name: formData.name,
      category,
      baseModel: formData.baseModel,
      provider: formData.provider,
      enabledParams: formData.enabledParams,
      paramOverrides: formData.paramOverrides,
      createTime: formData.createTime,
      updateTime: formData.createTime,
    }),
    [formData, category]
  );

  const staticTreeKeys = useMemo(() => {
    const set = new Set<string>();
    const walk = (list: CapabilityParamNode[]) => {
      for (const n of list) {
        set.add(n.key);
        if (n.children) walk(n.children);
      }
    };
    walk(paramTree);
    return set;
  }, [paramTree]);

  const extraModelHyperparams = useMemo(() => {
    if (!selectedModelObj) return [];
    return listModelDownstreamHyperparams(selectedModelObj, draftCapForGov).filter(
      (hp) => hp.status !== 'hidden' && !staticTreeKeys.has(hp.key)
    );
  }, [selectedModelObj, draftCapForGov, staticTreeKeys]);

  const renderParamTree = (nodes: CapabilityParamNode[], depth = 0): React.ReactNode => {
    return nodes.map((node) => {
      const gov = getCapabilityParamGovernanceState(
        selectedModelObj || undefined,
        draftCapForGov,
        node.key
      );
      if (!node.required && gov.status === 'hidden') {
        return null;
      }
      const isLockedByModel = !node.required && gov.status === 'locked';
      const checked = formData.enabledParams.includes(node.key) || !!node.required;
      const shortKey = node.key.split('.').pop() || node.key;
      const displayVal =
        gov.effectiveValue !== undefined
          ? Array.isArray(gov.effectiveValue)
            ? gov.effectiveValue.join(', ')
            : String(gov.effectiveValue)
          : '';
      return (
        <div key={node.key}>
          <div
            className={`flex items-center justify-between py-2.5 border-b border-slate-100 transition-colors ${
              isLockedByModel ? 'bg-amber-50/35' : 'hover:bg-slate-50/80'
            }`}
            style={{ paddingLeft: `${depth * 24 + 14}px`, paddingRight: '14px' }}
          >
            <div className="min-w-0 pr-3">
              <div className="flex items-center gap-2 flex-wrap">
                {depth > 0 && <span className="text-slate-300 font-mono text-xs">└</span>}
                <span className="font-mono text-xs font-semibold text-slate-900">{shortKey}</span>
                <span className="text-xs text-slate-600">{node.label}</span>
                <span className="font-mono text-[11px] text-slate-400">{node.type}</span>
                {node.required && (
                  <span className="text-[11px] text-red-600 font-medium inline-flex items-center gap-0.5">
                    <Lock size={10} /> 必传锁定
                  </span>
                )}
                {isLockedByModel && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] text-amber-800 font-medium inline-flex items-center gap-1">
                    <Lock size={10} /> 模型锁定 · {displayVal}
                  </span>
                )}
                {!node.required && !isLockedByModel && checked && displayVal !== '' && (
                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-mono text-[10px]">
                    默认 {displayVal}
                  </span>
                )}
              </div>
              {node.description && <p className="text-[11px] text-slate-400 mt-0.5">{node.description}</p>}
            </div>

            {isLockedByModel ? (
              <span className="text-[11px] text-amber-700 font-medium shrink-0 inline-flex items-center gap-1">
                <Lock size={12} /> 只读
              </span>
            ) : (
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                disabled={node.required}
                onClick={() => toggleParam(node.key, node.required)}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors shrink-0 ${
                  checked ? 'bg-blue-600' : 'bg-slate-300'
                } ${node.required ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    checked ? 'translate-x-[18px]' : 'translate-x-1'
                  }`}
                />
              </button>
            )}
          </div>
          {node.children && renderParamTree(node.children, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="h-full flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
      {/* 顶部标签 */}
      <div className="px-5 pt-3 border-b border-slate-200 bg-slate-50/70 flex items-center gap-6 shrink-0">
        <span className="pb-2.5 border-b-2 border-blue-600 text-blue-600 text-xs font-semibold">{meta.tabLabel}</span>
      </div>

      {/* 标题栏 */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <h2 className="text-base font-semibold text-slate-900">{meta.title}</h2>
        <button
          type="button"
          onClick={openCreate}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus size={15} /> 创建{meta.tabLabel}能力
        </button>
      </div>

      {/* 过滤栏 */}
      <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center gap-2.5 shrink-0">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => {
              setQueryText(e.target.value);
              setPage(1);
            }}
            placeholder="搜索能力 ID / 名称 / 底模"
            className="h-8 pl-8 pr-3 w-56 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
          />
        </div>
        <select
          value={queryProvider}
          onChange={(e) => {
            setQueryProvider(e.target.value);
            setPage(1);
          }}
          className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
        >
          <option value="">全部供应商</option>
          {providers.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            setQueryText('');
            setQueryProvider('');
            setPage(1);
          }}
          className="h-8 px-3 text-xs text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
        >
          <RotateCcw size={13} /> 重置
        </button>
      </div>

      {/* 表格 */}
      <div className="flex-1 overflow-auto">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 sticky top-0 z-10">
            <tr>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">AI 能力 ID</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">能力名称</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">绑定 AI 底模</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">供应商</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">已暴露参数</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">创建时间</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {pagedRows.map((row) => (
              <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                <td className="px-5 py-3.5 font-mono text-xs font-medium text-blue-700 whitespace-nowrap">{row.id}</td>
                <td className="px-5 py-3.5 font-medium text-slate-900 whitespace-nowrap">{row.name}</td>
                <td className="px-5 py-3.5 font-mono text-xs text-slate-700 whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <ProviderIcon provider={row.provider} size={15} />
                    <span>{row.baseModel}</span>
                    {(() => {
                      const m = db.models.find((item) => item.id === row.baseModel);
                      if (!m) return null;
                      const rd = getModelReadiness(m, db.channels, db.deployments || []);
                      if (rd.ready) return null;
                      return (
                        <span
                          title={`${rd.reason}：${rd.suggestion}`}
                          className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-sans"
                        >
                          未就绪
                        </span>
                      );
                    })()}
                  </div>
                </td>
                <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{row.provider}</td>
                <td className="px-5 py-3.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <span>{row.enabledParams.length} 项</span>
                    {row.invalidatedNotices && row.invalidatedNotices.length > 0 && (
                      <span
                        title={row.invalidatedNotices.map((n) => `「${n.label}」已失效`).join('、')}
                        className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-sans"
                      >
                        参数已变更
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-5 py-3.5 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                  {row.createTime}
                </td>
                <td className="px-5 py-3.5 text-xs space-x-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => openEdit(row)}
                    className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1"
                  >
                    <Edit2 size={14} /> 编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(row)}
                    className="text-slate-500 hover:text-red-600 inline-flex items-center gap-1"
                  >
                    <Trash2 size={14} /> 删除
                  </button>
                </td>
              </tr>
            ))}
            {pagedRows.length === 0 && (
              <tr>
                <td colSpan={7} className="py-16 text-center text-xs text-slate-400">
                  暂无{meta.tabLabel}能力，点击右上角创建并映射底层模型
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <DataTableFooter
        total={rows.length}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

      {/* 新增 / 编辑 抽屉 */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setIsDrawerOpen(false)} />
          <div className="relative w-full max-w-[600px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={16} className="text-blue-600" />
                <h3 className="text-sm font-semibold text-slate-900">
                  {isEditing ? `编辑${meta.tabLabel}能力` : `创建${meta.tabLabel}能力`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    <span className="text-red-500 mr-1">*</span>AI 能力名称
                  </label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => {
                      setFormData({ ...formData, name: e.target.value });
                      setErrors({ ...errors, name: '' });
                    }}
                    placeholder="例如：跨境商品详情文案生成"
                    className={`w-full h-9 px-3 text-sm border rounded-lg focus:outline-none focus:border-blue-600 ${
                      errors.name ? 'border-red-400' : 'border-slate-200'
                    }`}
                  />
                  {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    <span className="text-red-500 mr-1">*</span>AI 能力 ID
                  </label>
                  <input
                    type="text"
                    disabled={isEditing}
                    value={formData.id}
                    onChange={(e) => {
                      setFormData({ ...formData, id: e.target.value });
                      setErrors({ ...errors, id: '' });
                    }}
                    placeholder={meta.idPlaceholder}
                    className={`w-full h-9 px-3 text-sm font-mono border rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-400 ${
                      errors.id ? 'border-red-400' : 'border-slate-200'
                    }`}
                  />
                  {errors.id && <p className="text-xs text-red-600 mt-1">{errors.id}</p>}
                </div>
              </div>

              <hr className="border-slate-100" />

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    <span className="text-red-500 mr-1">*</span>绑定 AI 底模（按模型渠道分组）
                  </label>
                  <GroupedModelSelect
                    value={formData.baseModel}
                    onChange={(modelId) => {
                      const picked = db.models.find((m) => m.id === modelId);
                      setFormData((prev) => ({
                        ...prev,
                        baseModel: picked?.id || modelId,
                        provider: picked?.provider || '',
                        enabledParams: Array.from(new Set([...prev.enabledParams, ...requiredKeys])),
                      }));
                      setErrors({ ...errors, baseModel: '' });
                    }}
                    models={db.models}
                    channels={db.channels}
                    deployments={db.deployments || []}
                    filterFn={(m) => m.type === meta.modelType && m.enabled}
                    placeholder={`请选择已启用的${meta.modelType}底模...`}
                    emptyText={`暂无已启用的${meta.modelType}，请先在「模型管理 → 模型配置」开启`}
                  />
                  {errors.baseModel && <p className="text-xs text-red-600 mt-1">{errors.baseModel}</p>}
                  {formData.baseModel && !enabledCompatibleModels.some((m) => m.id === formData.baseModel) && (
                    <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-1.5 mt-2">
                      前置依赖异常：当前绑定的底模已在「模型管理」中停用或移除，请切换至其他已启用的底模。
                    </p>
                  )}
                  {selectedModelObj && selectedModelReadiness && !selectedModelReadiness.ready && (
                    <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-1.5 mt-2">
                      链路前置提醒：{selectedModelReadiness.reason}。{selectedModelReadiness.suggestion}
                    </p>
                  )}
                  {selectedModelObj && (() => {
                    const norm = normalizeModelConfig(selectedModelObj);
                    const activeCount = norm.hyperparametersEnabled ? (norm.hyperparameters || []).length : 0;
                    return (
                      <div className="mt-2 px-3 py-1.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center justify-between gap-2">
                        <span>
                          底模属性：{norm.isOpenSource ? '开源模型' : '闭源模型'} · 默认推理超参数{' '}
                          {norm.hyperparametersEnabled ? `${activeCount} 项生效` : '已禁用'}
                        </span>
                        <span className="font-mono text-slate-500">{norm.provider}</span>
                      </div>
                    );
                  })()}
                </div>

                {formData.baseModel && (
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">对外暴露参数</span>
                      <span className="text-slate-500 tabular-nums">
                        已开放 <span className="font-semibold text-blue-600">{formData.enabledParams.length}</span> 项
                      </span>
                    </div>
                    {formData.invalidatedNotices.length > 0 && (
                      <div className="px-3.5 py-2 bg-amber-50/70 border-b border-amber-200/70 flex flex-wrap items-center gap-1.5 text-[11px] text-amber-800">
                        {formData.invalidatedNotices.map((n) => (
                          <span
                            key={`${n.kind}_${n.key}`}
                            className="px-1.5 py-0.5 rounded bg-white border border-amber-200 font-medium"
                          >
                            「{n.label}」已失效
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="max-h-[340px] overflow-y-auto bg-white">
                      {renderParamTree(paramTree)}
                      {extraModelHyperparams.map((hp) => {
                        const isLocked = hp.status === 'locked';
                        const checked = formData.enabledParams.includes(hp.key);
                        const valPreview = Array.isArray(hp.effectiveValue)
                          ? hp.effectiveValue.join(', ')
                          : String(hp.effectiveValue ?? '');
                        return (
                          <div
                            key={hp.key}
                            className={`flex items-center justify-between py-2.5 px-3.5 border-b border-slate-100 ${
                              isLocked ? 'bg-amber-50/35' : 'hover:bg-slate-50/80'
                            }`}
                          >
                            <div className="min-w-0 pr-3">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-xs font-semibold text-slate-900">{hp.key}</span>
                                <span className="text-xs text-slate-600">{getParamDisplayLabel(hp.key)}</span>
                                <span className="font-mono text-[11px] text-slate-400">{hp.modelItem?.valueType || 'string'}</span>
                                {isLocked ? (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] text-amber-800 font-medium inline-flex items-center gap-1">
                                    <Lock size={10} /> 模型锁定 · {valPreview}
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]">
                                    模型默认 {valPreview}
                                  </span>
                                )}
                              </div>
                            </div>
                            {isLocked ? (
                              <span className="text-[11px] text-amber-700 font-medium shrink-0 inline-flex items-center gap-1">
                                <Lock size={12} /> 只读
                              </span>
                            ) : (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={checked}
                                onClick={() => toggleParam(hp.key, false)}
                                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors shrink-0 cursor-pointer ${
                                  checked ? 'bg-blue-600' : 'bg-slate-300'
                                }`}
                              >
                                <span
                                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                                    checked ? 'translate-x-[18px]' : 'translate-x-1'
                                  }`}
                                />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                保存能力配置
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={deleteTarget !== null}
        title="删除 AI 能力封装"
        description={
          deleteTarget
            ? `确定删除能力「${deleteTarget.name}」(${deleteTarget.id}) 吗？`
            : ''
        }
        note={
          deleteTarget && countReferencedApps(deleteTarget.id) > 0
            ? `注意：当前已有 ${countReferencedApps(deleteTarget.id)} 个应用绑定了此能力，确认删除后这些应用将自动下架并标记为「尚未配置」。`
            : undefined
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteCapability(deleteTarget.id);
            toast.success('AI 能力已删除');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}

// =========================================================================
// 资产管理 -> 预设管理
// =========================================================================
export function PresetManagementView() {
  const { db, upsertPreset, deletePreset } = usePlatform();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    category: 'text' as PromptPreset['category'],
    content: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.presets.filter(
      (p) => !q || p.name.toLowerCase().includes(q) || p.content.toLowerCase().includes(q)
    );
  }, [db.presets, query]);

  const paged = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const openCreate = () => {
    setEditingId(null);
    setForm({ name: '', category: 'text', content: '' });
    setErrors({});
    setDrawerOpen(true);
  };

  const openEdit = (p: PromptPreset) => {
    setEditingId(p.id);
    setForm({ name: p.name, category: p.category, content: p.content });
    setErrors({});
    setDrawerOpen(true);
  };

  const handleSubmit = () => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = '请输入预设名称';
    if (!form.content.trim()) errs.content = '请输入预设内容';
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    upsertPreset({
      id: editingId || undefined,
      name: form.name.trim(),
      category: form.category,
      content: form.content.trim(),
    });
    toast.success(editingId ? '提示词预设已更新' : '已新增提示词预设');
    setDrawerOpen(false);
  };

  return (
    <div className="h-full flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-5 pt-3 border-b border-slate-200 bg-slate-50/70 flex items-center gap-6 shrink-0">
        <span className="pb-2.5 border-b-2 border-blue-600 text-blue-600 text-xs font-semibold">提示词预设</span>
      </div>

      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <h2 className="text-base font-semibold text-slate-900">预设管理</h2>
        <button
          type="button"
          onClick={openCreate}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5"
        >
          <Plus size={15} /> 新增预设
        </button>
      </div>

      <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2.5 shrink-0">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="搜索预设名称或内容"
            className="h-8 pl-8 pr-3 w-64 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
          />
        </div>
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="h-8 px-2.5 text-xs text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
          >
            <RotateCcw size={13} /> 重置
          </button>
        )}
      </div>

      <div className="flex-1 overflow-auto">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 sticky top-0 z-10">
            <tr>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">预设名称</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">适用模态</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">预设内容</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">创建时间</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {paged.map((row) => (
              <tr key={row.id} className="hover:bg-slate-50/80">
                <td className="px-5 py-3.5 font-medium text-slate-900 whitespace-nowrap">{row.name}</td>
                <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                  {row.category === 'text'
                    ? '文本生成'
                    : row.category === 'img'
                    ? '图片生成'
                    : row.category === 'video'
                    ? '视频生成'
                    : row.category === 'audio'
                    ? '音频生成'
                    : '通用'}
                </td>
                <td className="px-5 py-3.5 text-xs text-slate-600 max-w-[440px] truncate" title={row.content}>
                  {row.content}
                </td>
                <td className="px-5 py-3.5 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                  {row.createTime}
                </td>
                <td className="px-5 py-3.5 text-xs space-x-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => openEdit(row)}
                    className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1"
                  >
                    <Edit2 size={14} /> 编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteId(row.id)}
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
        total={filtered.length}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setDrawerOpen(false)} />
          <div className="relative w-full max-w-[520px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">{editingId ? '编辑提示词预设' : '新增提示词预设'}</h3>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  <span className="text-red-500 mr-1">*</span>预设名称
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="例如：海外增长爆款文案专家"
                  className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
                {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">适用模态分类</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value as PromptPreset['category'] })}
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  <option value="text">文本生成</option>
                  <option value="img">图片生成</option>
                  <option value="video">视频生成</option>
                  <option value="audio">音频生成</option>
                  <option value="general">通用预设</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  <span className="text-red-500 mr-1">*</span>预设提示词内容
                </label>
                <textarea
                  rows={10}
                  value={form.content}
                  onChange={(e) => setForm({ ...form, content: e.target.value })}
                  placeholder="输入标准化 Prompt 内容..."
                  className="w-full p-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 leading-relaxed"
                />
                {errors.content && <p className="text-xs text-red-600 mt-1">{errors.content}</p>}
              </div>
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                保存预设
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={deleteId !== null}
        title="删除提示词预设"
        description="确定删除该预设吗？已绑定该预设的应用将不再加载预设前缀。"
        onCancel={() => setDeleteId(null)}
        onConfirm={() => {
          if (deleteId) {
            deletePreset(deleteId);
            toast.success('提示词预设已删除');
          }
          setDeleteId(null);
        }}
      />
    </div>
  );
}
