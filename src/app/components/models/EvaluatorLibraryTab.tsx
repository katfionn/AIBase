import React, { useMemo, useState } from 'react';
import {
  Copy,
  Edit3,
  Play,
  Plus,
  Search,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import type {
  EvalRuleConfig,
  EvaluationEvaluatorTemplate,
  EvaluationEvaluatorType,
  EvaluationModality,
} from '../../types/platform';
import {
  ALL_EVALUATION_MODALITIES,
  BUILTIN_EVALUATORS,
  MODALITY_META,
} from '../../utils/multimodalEvaluation';
import { GlassSelect } from '../obsidian/GlassSelect';

interface EvaluatorLibraryTabProps {
  evaluators: EvaluationEvaluatorTemplate[];
  onUpsert: (
    ev: Omit<EvaluationEvaluatorTemplate, 'id' | 'updatedAt'> & { id?: string }
  ) => EvaluationEvaluatorTemplate;
  onDelete: (id: string) => void;
  onLaunchWithEvaluator: (ev: EvaluationEvaluatorTemplate) => void;
}

const EVALUATOR_TYPE_LABELS: Record<EvaluationEvaluatorType, string> = {
  hybrid: '规则 + AI 混合裁判',
  llm_judge: 'LLM / VLM 智能裁判',
  rule: '确定性数学 / 规则校验',
  human: '人工盲测评估',
};

export function EvaluatorLibraryTab({
  evaluators,
  onUpsert,
  onDelete,
  onLaunchWithEvaluator,
}: EvaluatorLibraryTabProps) {
  const effectiveList = useMemo(
    () => (evaluators.length > 0 ? evaluators : BUILTIN_EVALUATORS),
    [evaluators]
  );

  const [modalityFilter, setModalityFilter] = useState<'all' | EvaluationModality>('all');
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);

  // 编辑表单状态
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [modality, setModality] = useState<EvaluationModality>('text');
  const [evaluatorType, setEvaluatorType] = useState<EvaluationEvaluatorType>('hybrid');
  const [description, setDescription] = useState('');
  const [rubric, setRubric] = useState('');
  const [passThreshold, setPassThreshold] = useState<number>(75);
  const [requireJson, setRequireJson] = useState(false);
  const [maxCerPct, setMaxCerPct] = useState<string>('10');
  const [minRecallAtK, setMinRecallAtK] = useState<string>('75');
  const [retrievalTopK, setRetrievalTopK] = useState<string>('3');
  const [forbiddenKws, setForbiddenKws] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return effectiveList.filter((ev) => {
      if (modalityFilter !== 'all' && ev.modality !== modalityFilter) return false;
      if (q) {
        const hay = `${ev.name} ${ev.description} ${ev.rubric || ''} ${MODALITY_META[ev.modality].label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [effectiveList, modalityFilter, search]);

  const openEditor = (tpl?: EvaluationEvaluatorTemplate, isClone = false) => {
    if (tpl) {
      setEditingId(isClone ? undefined : tpl.id);
      setName(isClone ? `${tpl.name}（自定义副本）` : tpl.name);
      setModality(tpl.modality);
      setEvaluatorType(tpl.type);
      setDescription(tpl.description);
      setRubric(tpl.rubric || '');
      setPassThreshold(tpl.passThreshold ?? 75);
      setRequireJson(Boolean(tpl.ruleConfig?.requireJson));
      setMaxCerPct(String(tpl.ruleConfig?.maxCerPct ?? 10));
      setMinRecallAtK(String(tpl.ruleConfig?.minRecallAtK ?? 75));
      setRetrievalTopK(String(tpl.ruleConfig?.retrievalTopK ?? 3));
      setForbiddenKws((tpl.ruleConfig?.forbiddenKeywords || []).join(', '));
    } else {
      setEditingId(undefined);
      setName('');
      setModality(modalityFilter === 'all' ? 'text' : modalityFilter);
      setEvaluatorType('hybrid');
      setDescription('');
      setRubric('请结合业务标准对模型输出进行 0-100 分逐维评分并给出裁决理由。');
      setPassThreshold(75);
      setRequireJson(false);
      setMaxCerPct('10');
      setMinRecallAtK('75');
      setRetrievalTopK('3');
      setForbiddenKws('');
    }
    setEditorOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const forbid = forbiddenKws
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const ruleConfig: EvalRuleConfig = {
      passThreshold,
      ...(modality === 'text' || modality === 'vision' ? { requireJson } : {}),
      ...(modality === 'audio' && Number(maxCerPct) > 0 ? { maxCerPct: Number(maxCerPct) } : {}),
      ...(modality === 'retrieval'
        ? {
            minRecallAtK: Number(minRecallAtK) || 75,
            retrievalTopK: Number(retrievalTopK) || 3,
          }
        : {}),
      ...(forbid.length > 0 ? { forbiddenKeywords: forbid } : {}),
    };

    onUpsert({
      id: editingId,
      name: name.trim(),
      modality,
      type: evaluatorType,
      description: description.trim() || `${MODALITY_META[modality].label}自定义评分模板`,
      rubric: rubric.trim() || undefined,
      ruleConfig,
      passThreshold,
      isBuiltin: false,
    });
    setEditorOpen(false);
  };

  return (
    <div className="space-y-4">
      {/* 顶部过滤与新建条 */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setModalityFilter('all')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              modalityFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            全部模态 ({effectiveList.length})
          </button>
          {ALL_EVALUATION_MODALITIES.map((mod) => {
            const cnt = effectiveList.filter((e) => e.modality === mod).length;
            return (
              <button
                key={mod}
                type="button"
                onClick={() => setModalityFilter(mod)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  modalityFilter === mod
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {MODALITY_META[mod].shortLabel} ({cnt})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索评估器名称或准则…"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="button"
            onClick={() => openEditor()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            新建评估器
          </button>
        </div>
      </div>

      {/* 评估器卡片网格 */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          暂无匹配的评估器模板，点击右上角「新建评估器」可沉淀业务专属评分标准。
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((ev) => {
            const meta = MODALITY_META[ev.modality];
            return (
              <div
                key={ev.id}
                className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">{ev.name}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                        <span className="font-medium text-blue-700">{meta.label}</span>
                        <span>·</span>
                        <span>{EVALUATOR_TYPE_LABELS[ev.type]}</span>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-slate-500 border border-slate-200 rounded px-1.5 py-0.5 shrink-0 tabular-nums">
                      ≥{ev.passThreshold ?? 75}分
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">{ev.description}</p>

                  {ev.rubric && (
                    <div className="mt-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px] text-slate-600 line-clamp-3 leading-relaxed">
                      {ev.rubric}
                    </div>
                  )}

                  {ev.ruleConfig && (
                    <div className="mt-2 text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                      {ev.ruleConfig.requireJson && <span>JSON 语法强校验</span>}
                      {ev.ruleConfig.maxCerPct !== undefined && <span>CER ≤ {ev.ruleConfig.maxCerPct}%</span>}
                      {ev.ruleConfig.minRecallAtK !== undefined && (
                        <span>
                          Recall@{ev.ruleConfig.retrievalTopK || 3} ≥ {ev.ruleConfig.minRecallAtK}%
                        </span>
                      )}
                      {ev.ruleConfig.forbiddenKeywords && ev.ruleConfig.forbiddenKeywords.length > 0 && (
                        <span>红线禁词 {ev.ruleConfig.forbiddenKeywords.length} 项</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    {ev.isBuiltin ? '系统内置' : `自定义 · ${ev.updatedAt.slice(0, 10)}`}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditor(ev, true)}
                      title="复制为自定义模板"
                      className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {!ev.isBuiltin && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditor(ev, false)}
                          title="编辑评估器"
                          className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(ev.id)}
                          title="删除评估器"
                          className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onLaunchWithEvaluator(ev)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      发起评测
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 新建 / 编辑评估器弹窗 */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-slate-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  {editingId ? '编辑自定义评估器' : '新建可复用评估器模板'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">评估器名称 *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：电商商品图 Gecko 严格合规评估器"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-800 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">适用模态</label>
                  <GlassSelect
                    value={modality}
                    onChange={(e) => setModality(e.target.value as EvaluationModality)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
                  >
                    {ALL_EVALUATION_MODALITIES.map((mod) => (
                      <option key={mod} value={mod}>
                        {MODALITY_META[mod].label}（{MODALITY_META[mod].keyMetricLabel}）
                      </option>
                    ))}
                  </GlassSelect>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">评分引擎形态</label>
                  <GlassSelect
                    value={evaluatorType}
                    onChange={(e) => setEvaluatorType(e.target.value as EvaluationEvaluatorType)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
                  >
                    {Object.entries(EVALUATOR_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </GlassSelect>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">通过分数线（0–100）</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={passThreshold}
                    onChange={(e) => setPassThreshold(Number(e.target.value) || 75)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-800 tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">用途说明</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="简述该评估器适用的业务场景与核心考察指标"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">裁判评分准则（Rubric Prompt）</label>
                <textarea
                  rows={4}
                  value={rubric}
                  onChange={(e) => setRubric(e.target.value)}
                  placeholder="定义 4 个核心维度的打分细则与扣分项…"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* 模态专属规则门槛 */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="font-semibold text-slate-800">确定性校验与自动准入门槛</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(modality === 'text' || modality === 'vision') && (
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={requireJson}
                        onChange={(e) => setRequireJson(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      强制校验输出为合法 JSON 格式
                    </label>
                  )}
                  {modality === 'audio' && (
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">ASR 字错率上限 CER (%)</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={maxCerPct}
                        onChange={(e) => setMaxCerPct(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                      />
                    </div>
                  )}
                  {modality === 'retrieval' && (
                    <>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">检索 Top-K 窗口</label>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={retrievalTopK}
                          onChange={(e) => setRetrievalTopK(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">最低 Recall@K 门槛 (%)</label>
                        <input
                          type="number"
                          min={10}
                          max={100}
                          value={minRecallAtK}
                          onChange={(e) => setMinRecallAtK(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                      </div>
                    </>
                  )}
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-600 mb-1">红线禁词（逗号分隔，命中即拦截）</label>
                    <input
                      type="text"
                      value={forbiddenKws}
                      onChange={(e) => setForbiddenKws(e.target.value)}
                      placeholder="例如：全网第一, 绝对有效, 内部密钥"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
              >
                保存评估器模板
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
