import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Database,
  FileBarChart,
  Play,
  Plus,
  Scale,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { usePlatform } from '../../store/platformStore';
import { runEvaluationJob } from '../../services/dataAdapter';
import type {
  EvalMetricWeight,
  EvalRuleConfig,
  EvaluationDatasetSource,
  EvaluationEvaluatorType,
  EvaluationMode,
  ModelEvaluationJob,
} from '../../types/platform';
import {
  BUILTIN_BENCHMARKS,
  DEFAULT_EVAL_METRICS,
  DEFAULT_JUDGE_RUBRIC,
  findBuiltinBenchmark,
  runLocalDemoEvaluation,
  type BuiltinBenchmarkSuite,
} from '../../utils/evaluationEngine';
import { DemoLocalStorageBar } from '../platform/DemoLocalStorageBar';
import { EvaluationLeaderboardTab } from './EvaluationLeaderboardTab';
import { EvaluationReportDrawer } from './EvaluationReportDrawer';

const EVALUATOR_OPTIONS: Array<{
  id: EvaluationEvaluatorType;
  label: string;
  desc: string;
}> = [
  { id: 'hybrid', label: '规则 + LLM 混合裁判', desc: '确定性格式/红线校验 + 裁判模型多维打分（推荐）' },
  { id: 'llm_judge', label: 'LLM-as-a-Judge 裁判', desc: '由强模型按 Rubric 评分准则逐样本打分与胜负裁决' },
  { id: 'rule', label: '确定性规则校验', desc: 'JSON 语法、关键词命中、红线拦截、文本重合度（零额外成本）' },
  { id: 'human', label: '人工复核评测', desc: '先完成模型推理输出，再由业务/质检人员逐条裁决' },
];

export function ModelEvaluationPanel() {
  const {
    db,
    runtimeMode,
    createEvaluationJob,
    updateEvaluationJob,
    saveEvaluationHumanReview,
    reflowEvaluationCaseToDataset,
    deleteEvaluationJob,
  } = usePlatform();

  const evaluations = db.evaluations || [];
  const enabledModels = useMemo(() => db.models.filter((m) => m.type === '语言模型' && m.enabled), [db.models]);
  const allLanguageModels = useMemo(
    () => (enabledModels.length > 0 ? enabledModels : db.models.filter((m) => m.type === '语言模型')),
    [enabledModels, db.models]
  );

  const [subTab, setSubTab] = useState<'tasks' | 'leaderboard' | 'benchmarks'>('tasks');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'running' | 'failed'>('all');
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const [runningEvalId, setRunningEvalId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // 新建评测向导弹窗状态
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [evalMode, setEvalMode] = useState<EvaluationMode>('arena_ab');
  const [targetModelIds, setTargetModelIds] = useState<string[]>(() =>
    allLanguageModels.slice(0, 2).map((m) => m.id)
  );
  const [datasetSource, setDatasetSource] = useState<EvaluationDatasetSource>('builtin_benchmark');
  const [selectedBenchmarkId, setSelectedBenchmarkId] = useState<string>(BUILTIN_BENCHMARKS[0].id);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(() => db.datasets[0]?.id || '');
  const [evaluatorType, setEvaluatorType] = useState<EvaluationEvaluatorType>('hybrid');
  const [judgeModelId, setJudgeModelId] = useState<string>(
    () => allLanguageModels.find((m) => m.id.includes('gpt-4') || m.id.includes('claude'))?.id || allLanguageModels[0]?.id || ''
  );
  const [judgeRubric, setJudgeRubric] = useState<string>(DEFAULT_JUDGE_RUBRIC);
  const [systemPrompt, setSystemPrompt] = useState<string>('');
  const [temperature, setTemperature] = useState<number>(0.2);
  const [maxTokens, setMaxTokens] = useState<number>(768);
  const [sampleLimit, setSampleLimit] = useState<number>(8);
  const [requireValidJson, setRequireValidJson] = useState<boolean>(false);
  const [requiredKeywordsStr, setRequiredKeywordsStr] = useState<string>('');
  const [forbiddenKeywordsStr, setForbiddenKeywordsStr] = useState<string>('');
  const [maxChars, setMaxChars] = useState<string>('');
  const [metricWeights, setMetricWeights] = useState<EvalMetricWeight[]>(DEFAULT_EVAL_METRICS);

  const activeReport = useMemo(
    () => (activeReportId ? evaluations.find((e) => e.id === activeReportId) || null : null),
    [evaluations, activeReportId]
  );

  // 顶栏核心 KPI
  const kpis = useMemo(() => {
    const completed = evaluations.filter((e) => e.status === 'completed');
    const evaluatedModels = new Set<string>();
    let badCases = 0;
    for (const ev of completed) {
      (ev.targetModelIds?.length ? ev.targetModelIds : [ev.modelId]).forEach((m) => evaluatedModels.add(m));
      badCases += (ev.cases || []).filter((c) => !c.passed).length;
    }
    const avgAcc =
      completed.length > 0
        ? Number((completed.reduce((a, b) => a + b.accuracyScore, 0) / completed.length).toFixed(1))
        : 0;
    const avgSafety =
      completed.length > 0
        ? Number((completed.reduce((a, b) => a + b.safetyPassRate, 0) / completed.length).toFixed(1))
        : 100;
    return {
      totalJobs: evaluations.length,
      completedJobs: completed.length,
      evaluatedModels: evaluatedModels.size,
      avgAcc,
      avgSafety,
      badCases,
    };
  }, [evaluations]);

  const filteredEvaluations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return evaluations.filter((ev) => {
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
      if (q) {
        const hay = `${ev.name} ${ev.modelId} ${(ev.targetModelIds || []).join(' ')} ${ev.datasetName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [evaluations, statusFilter, searchQuery]);

  const openCreateModalWithPreset = (preset?: {
    source: EvaluationDatasetSource;
    id: string;
    label: string;
    requireJson?: boolean;
  }) => {
    const defaultTargets =
      allLanguageModels.length >= 2
        ? [allLanguageModels[0].id, allLanguageModels[1].id]
        : allLanguageModels.slice(0, 1).map((m) => m.id);
    setTargetModelIds(defaultTargets);
    setEvalMode(defaultTargets.length >= 2 ? 'arena_ab' : 'single');
    if (preset) {
      setDatasetSource(preset.source);
      if (preset.source === 'builtin_benchmark') {
        setSelectedBenchmarkId(preset.id);
      } else {
        setSelectedDatasetId(preset.id);
      }
      setName(`${preset.label} · 多模型对比评测`);
      setRequireValidJson(Boolean(preset.requireJson));
    } else {
      setName('');
      setRequireValidJson(false);
    }
    setCreateOpen(true);
  };

  const toggleCandidateModel = (modelId: string) => {
    if (evalMode === 'single') {
      setTargetModelIds([modelId]);
      return;
    }
    setTargetModelIds((prev) => {
      if (prev.includes(modelId)) {
        return prev.length > 1 ? prev.filter((id) => id !== modelId) : prev;
      }
      if (prev.length >= 4) return [...prev.slice(1), modelId];
      return [...prev, modelId];
    });
  };

  const executeJob = async (job: ModelEvaluationJob) => {
    setRunningEvalId(job.id);
    setBanner(null);

    if (runtimeMode === 'production') {
      const res = await runEvaluationJob('production', job.id, job);
      setRunningEvalId(null);
      if (res.ok && res.evaluation) {
        updateEvaluationJob(res.evaluation);
        setActiveReportId(res.evaluation.id);
        setBanner({ type: 'ok', text: `生产评测「${res.evaluation.name}」执行完成，综合准确率 ${res.evaluation.accuracyScore}%` });
      } else {
        updateEvaluationJob({
          ...job,
          status: 'failed',
          errorMessage: res.error || '评测执行失败',
        });
        setBanner({ type: 'err', text: res.error || '生产评测执行失败，请检查模型渠道或自建节点连通性' });
      }
      return;
    }

    // Demo 模式：浏览器本地完整执行（支持内置公共基准集与用户自定义数据集 + 确定性规则校验 + 护栏审计）
    const samples: Array<{ id: string; input: string; expected: string; category?: string; ruleConfig?: EvalRuleConfig }> = [];
    if ((job.datasetSource || 'custom_dataset') === 'builtin_benchmark') {
      const suite = findBuiltinBenchmark(job.datasetId);
      if (suite) {
        for (const s of suite.samples.slice(0, job.sampleLimit || 10)) {
          samples.push({
            id: s.id,
            input: s.input,
            expected: s.expected,
            category: s.category,
            ruleConfig: s.ruleConfig,
          });
        }
      }
    } else {
      const ds = db.datasets.find((d) => d.id === job.datasetId);
      for (const s of (ds?.samples || []).slice(0, job.sampleLimit || 10)) {
        samples.push({
          id: s.id,
          input: s.input,
          expected: s.output,
          category: ds?.type.toUpperCase(),
        });
      }
    }

    if (samples.length === 0) {
      setRunningEvalId(null);
      setBanner({ type: 'err', text: '所选样本集为空，请先录入样本或切换行业公共基准集' });
      return;
    }

    // 短暂异步让 UI 显示执行态，再产出完整结构化报告
    await new Promise((r) => setTimeout(r, 260));
    const finished = runLocalDemoEvaluation({
      job,
      samples,
      guardrailRules: db.guardrailRules || [],
    });
    updateEvaluationJob(finished);
    setRunningEvalId(null);
    setActiveReportId(finished.id);
    setBanner({
      type: 'ok',
      text: `本地评测「${finished.name}」已完成（共 ${finished.totalSamples} 条样本 · ${
        (finished.targetModelIds || [finished.modelId]).length
      } 个候选模型），已自动持久化至浏览器存储`,
    });
  };

  const handleCreateAndRun = async (e: React.FormEvent) => {
    e.preventDefault();
    const candidates = targetModelIds.filter(Boolean);
    if (candidates.length === 0) {
      setBanner({ type: 'err', text: '请至少选择 1 个待测模型' });
      return;
    }
    if (evalMode === 'arena_ab' && candidates.length < 2) {
      setBanner({ type: 'err', text: '多模型 A/B 竞技场模式请至少选择 2 个候选模型' });
      return;
    }

    let datasetId = selectedDatasetId;
    let datasetName = '';
    if (datasetSource === 'builtin_benchmark') {
      const bm = findBuiltinBenchmark(selectedBenchmarkId);
      if (!bm) {
        setBanner({ type: 'err', text: '请选择有效的公共基准集' });
        return;
      }
      datasetId = bm.id;
      datasetName = bm.name;
    } else {
      const ds = db.datasets.find((d) => d.id === selectedDatasetId);
      if (!ds || ds.samples.length === 0) {
        setBanner({ type: 'err', text: '请选择包含样本的自有数据集，或切换为行业公共基准集' });
        return;
      }
      datasetId = ds.id;
      datasetName = ds.name;
    }

    const reqKws = requiredKeywordsStr
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const forbidKws = forbiddenKeywordsStr
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const ruleConfig: EvalRuleConfig | undefined =
      requireValidJson || reqKws.length > 0 || forbidKws.length > 0 || Number(maxChars) > 0
        ? {
            requireJson: requireValidJson,
            requiredKeywords: reqKws.length > 0 ? reqKws : undefined,
            forbiddenKeywords: forbidKws.length > 0 ? forbidKws : undefined,
            maxChars: Number(maxChars) > 0 ? Number(maxChars) : undefined,
          }
        : undefined;

    const jobTitle =
      name.trim() ||
      `${candidates.slice(0, 2).join(' vs ')}${candidates.length > 2 ? ` 等${candidates.length}模型` : ''} · ${datasetName}`;

    const created = createEvaluationJob({
      name: jobTitle,
      evalMode,
      evaluatorType,
      datasetSource,
      modelId: candidates[0],
      baselineModelId: candidates[1],
      targetModelIds: candidates,
      judgeModelId: evaluatorType === 'llm_judge' || evaluatorType === 'hybrid' ? judgeModelId : undefined,
      judgeRubric: evaluatorType === 'llm_judge' || evaluatorType === 'hybrid' ? judgeRubric : undefined,
      systemPrompt: systemPrompt.trim() || undefined,
      temperature,
      maxTokens,
      sampleLimit,
      ruleConfig,
      metricWeights,
      datasetId,
      datasetName,
      status: 'running',
      totalSamples: 0,
      accuracyScore: 0,
      instructionScore: 0,
      safetyPassRate: 100,
      avgLatencyMs: 0,
      cases: [],
    });

    setCreateOpen(false);
    await executeJob(created);
  };

  return (
    <div className="space-y-4">
      {/* Demo 本地引擎与目录持久化条 */}
      <DemoLocalStorageBar module="evaluation" />

      {/* 顶部标题与发起按钮 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">模型评测中心</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            支持多模型 A/B 竞技场、行业公共基准集与自有数据集评测、确定性规则校验、LLM-as-a-Judge 裁判及 Bad Case 人工复核回流
          </p>
        </div>
        <button
          type="button"
          onClick={() => openCreateModalWithPreset()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          新建评测任务
        </button>
      </div>

      {/* 状态提示条 */}
      {banner && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            {banner.text}
          </span>
          <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4 格精简 KPI 概览 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">评测任务数</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{kpis.totalJobs}</div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">已完成 {kpis.completedJobs} 份报告</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">已测评模型覆盖</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{kpis.evaluatedModels}</div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            平台可用语言模型 {allLanguageModels.length} 个
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">平均准确率 / 安全合规</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {kpis.avgAcc}% <span className="text-sm font-medium text-emerald-700">/ {kpis.avgSafety}%</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">含内容护栏与规则自动巡检</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">待优化 Bad Cases</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            <span className={kpis.badCases > 0 ? 'text-rose-600' : 'text-emerald-700'}>{kpis.badCases}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">支持人工复核并回流至微调集</div>
        </div>
      </div>

      {/* 三段式下划线主导航 */}
      <div className="border-b border-slate-200 flex items-center gap-6 text-xs font-medium">
        {[
          { id: 'tasks' as const, label: `评测任务 (${evaluations.length})`, icon: FileBarChart },
          { id: 'leaderboard' as const, label: '模型排行榜与能力雷达', icon: Award },
          { id: 'benchmarks' as const, label: `公共基准库与数据集 (${BUILTIN_BENCHMARKS.length + db.datasets.length})`, icon: BookOpen },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`pb-2.5 inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1：评测任务列表 */}
      {subTab === 'tasks' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索任务名、模型 ID 或数据集…"
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-xs">
              {(
                [
                  ['all', '全部'],
                  ['completed', '已完成'],
                  ['running', '执行中'],
                  ['failed', '失败'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStatusFilter(id)}
                  className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === id ? 'bg-white text-slate-900 font-medium shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredEvaluations.length === 0 ? (
            <div className="p-12 text-center">
              <Activity className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <div className="text-sm font-medium text-slate-800">暂无匹配的评测任务</div>
              <p className="text-xs text-slate-500 mt-1">
                点击右上角「新建评测任务」，选用行业基准集或自有数据集即可发起单模型/多模型对比评测。
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 pl-4 pr-3">任务名称 / 模式</th>
                    <th className="py-2.5 px-3">待测候选模型</th>
                    <th className="py-2.5 px-3">评测集 / 评分方式</th>
                    <th className="py-2.5 px-3 text-right">准确率 / 安全</th>
                    <th className="py-2.5 px-3 text-right">平均延迟</th>
                    <th className="py-2.5 px-3">状态</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEvaluations.map((ev) => {
                    const models =
                      ev.targetModelIds && ev.targetModelIds.length > 0
                        ? ev.targetModelIds
                        : [ev.modelId, ...(ev.baselineModelId ? [ev.baselineModelId] : [])];
                    const isBusy = runningEvalId === ev.id || ev.status === 'running';
                    const failCnt = (ev.cases || []).filter((c) => !c.passed).length;

                    return (
                      <tr key={ev.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pl-4 pr-3 max-w-xs">
                          <button
                            type="button"
                            onClick={() => setActiveReportId(ev.id)}
                            className="font-semibold text-slate-900 hover:text-blue-700 text-left truncate block max-w-full cursor-pointer"
                          >
                            {ev.name}
                          </button>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {ev.evalMode === 'arena_ab' || models.length >= 2 ? '多模型 A/B 竞技场' : '单模型基准'} ·{' '}
                            {ev.createdAt}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-mono text-[11px] text-slate-800 space-y-0.5">
                            {models.slice(0, 3).map((m) => (
                              <div key={m} className="truncate max-w-[180px]">
                                {m}
                              </div>
                            ))}
                            {models.length > 3 && (
                              <div className="text-slate-400">+{models.length - 3} 个模型</div>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="text-slate-800 font-medium truncate max-w-[200px]">{ev.datasetName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {ev.totalSamples} 样本 ·{' '}
                            {ev.evaluatorType === 'rule'
                              ? '确定性规则'
                              : ev.evaluatorType === 'llm_judge'
                                ? 'LLM 裁判'
                                : ev.evaluatorType === 'human'
                                  ? '人工复核'
                                  : '规则+LLM混合'}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          <div className="font-semibold text-slate-900">
                            {ev.accuracyScore}%{' '}
                            <span className="text-emerald-700 font-medium">/ {ev.safetyPassRate}%</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {failCnt > 0 ? (
                              <span className="text-rose-600">{failCnt} Bad Cases</span>
                            ) : (
                              '全量通过'
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700">
                          <div>{ev.avgLatencyMs} ms</div>
                          {ev.estimatedCostUsd !== undefined && (
                            <div className="text-[11px] text-slate-400">${ev.estimatedCostUsd.toFixed(4)}</div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              ev.status === 'completed'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : ev.status === 'failed'
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-blue-50 text-blue-700 border border-blue-200'
                            }`}
                          >
                            {isBusy ? '执行中' : ev.status === 'completed' ? '已完成' : '失败'}
                          </span>
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setActiveReportId(ev.id)}
                              className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              查看报告
                            </button>
                            <button
                              type="button"
                              onClick={() => executeJob(ev)}
                              disabled={isBusy}
                              title="重新运行评测"
                              className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-blue-700 cursor-pointer disabled:opacity-40"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (activeReportId === ev.id) setActiveReportId(null);
                                deleteEvaluationJob(ev.id);
                              }}
                              title="删除任务"
                              className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2：模型排行榜与能力雷达 */}
      {subTab === 'leaderboard' && <EvaluationLeaderboardTab evaluations={evaluations} />}

      {/* Tab 3：公共基准库与自有数据集 */}
      {subTab === 'benchmarks' && (
        <div className="space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h4 className="text-sm font-semibold text-slate-900">内置行业标准基准集（Built-in Benchmarks）</h4>
              <span className="text-xs text-slate-500">开箱即用，支持生产环境与 Demo 离线一键运行</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {BUILTIN_BENCHMARKS.map((bm: BuiltinBenchmarkSuite) => (
                <div
                  key={bm.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{bm.name}</span>
                      <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                        {bm.samples.length} 题 · {bm.shortTag}
                      </span>
                    </div>
                    <div className="text-[11px] text-blue-700 font-medium mt-1">
                      {bm.domain} · 推荐 {bm.recommendedEvaluator === 'rule' ? '规则校验' : bm.recommendedEvaluator === 'llm_judge' ? 'LLM裁判' : '混合裁判'}
                    </div>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{bm.description}</p>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400 truncate">
                      示例：{bm.samples[0]?.input.slice(0, 26)}…
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openCreateModalWithPreset({
                          source: 'builtin_benchmark',
                          id: bm.id,
                          label: bm.name,
                          requireJson: bm.id === 'builtin_json_structured',
                        })
                      }
                      className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      发起评测
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h4 className="text-sm font-semibold text-slate-900">平台自有业务数据集（同步自「数据管理」）</h4>
              <span className="text-xs text-slate-500 tabular-nums">共 {db.datasets.length} 个数据集</span>
            </div>
            {db.datasets.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                暂无自有数据集，可前往「数据管理 -&gt; 数据集」导入 JSONL / CSV 或从线上任务回流样本。
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {db.datasets.map((ds) => (
                  <div
                    key={ds.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 truncate">{ds.name}</span>
                        <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                          {ds.samples.length} 样本
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        类型：{ds.type.toUpperCase()} · 更新于 {ds.updatedAt}
                      </div>
                      <p className="text-xs text-slate-600 mt-1.5 line-clamp-2">{ds.desc || '业务自定义微调与评测数据集'}</p>
                    </div>
                    <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-[11px] text-slate-400 font-mono">{ds.id}</span>
                      <button
                        type="button"
                        disabled={ds.samples.length === 0}
                        onClick={() =>
                          openCreateModalWithPreset({
                            source: 'custom_dataset',
                            id: ds.id,
                            label: ds.name,
                          })
                        }
                        className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                      >
                        用此集评测
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 新建评测任务配置向导弹窗 */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateAndRun}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">新建模型评测任务</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  对标云端推理评测标准：支持多模型并排 A/B、确定性规则校验与 LLM-as-a-Judge 自动化裁决
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              {/* 1. 基础名称与评测模式 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">任务名称（可选，留空自动生成）</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：Qwen2.5-72B vs GPT-4o 客服指令评测"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">评测形态</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEvalMode('arena_ab');
                        if (targetModelIds.length < 2 && allLanguageModels.length >= 2) {
                          setTargetModelIds(allLanguageModels.slice(0, 2).map((m) => m.id));
                        }
                      }}
                      className={`px-3 py-2 rounded-lg border text-left cursor-pointer transition-colors ${
                        evalMode === 'arena_ab'
                          ? 'border-blue-600 bg-blue-50/60 text-blue-800'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-semibold flex items-center gap-1.5">
                        <Scale className="w-3.5 h-3.5" /> 多模型 A/B 竞技场
                      </div>
                      <div className="text-[11px] opacity-75 mt-0.5">同题并行对比 2~4 个模型</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEvalMode('single');
                        setTargetModelIds((prev) => prev.slice(0, 1));
                      }}
                      className={`px-3 py-2 rounded-lg border text-left cursor-pointer transition-colors ${
                        evalMode === 'single'
                          ? 'border-blue-600 bg-blue-50/60 text-blue-800'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-semibold flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5" /> 单模型基准回归
                      </div>
                      <div className="text-[11px] opacity-75 mt-0.5">评估单一模型上线达标率</div>
                    </button>
                  </div>
                </div>
              </div>

              {/* 2. 候选模型勾选 */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-medium text-slate-700">
                    选择待测模型（{evalMode === 'single' ? '单选' : `多选 2~4 个，当前已选 ${targetModelIds.length} 个`}）
                  </label>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {allLanguageModels.map((m) => {
                    const checked = targetModelIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleCandidateModel(m.id)}
                        className={`px-3 py-2 rounded-lg border text-left flex items-center gap-2 transition-colors cursor-pointer ${
                          checked
                            ? 'border-blue-600 bg-blue-50/50 text-slate-900'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-mono font-semibold truncate text-[11px]">{m.id}</div>
                          <div className="text-[10px] text-slate-500 truncate">{m.provider}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. 评测样本来源（公共基准集 vs 自有数据集） */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-slate-600" /> 评测样本集来源
                  </label>
                  <div className="flex items-center gap-1 bg-white border border-slate-200 p-0.5 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setDatasetSource('builtin_benchmark')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        datasetSource === 'builtin_benchmark' ? 'bg-slate-900 text-white' : 'text-slate-600'
                      }`}
                    >
                      行业公共基准集 ({BUILTIN_BENCHMARKS.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDatasetSource('custom_dataset')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        datasetSource === 'custom_dataset' ? 'bg-slate-900 text-white' : 'text-slate-600'
                      }`}
                    >
                      自有业务数据集 ({db.datasets.length})
                    </button>
                  </div>
                </div>

                {datasetSource === 'builtin_benchmark' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {BUILTIN_BENCHMARKS.map((bm) => (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => {
                          setSelectedBenchmarkId(bm.id);
                          setRequireValidJson(bm.id === 'builtin_json_structured');
                        }}
                        className={`p-2.5 rounded-lg border text-left cursor-pointer ${
                          selectedBenchmarkId === bm.id
                            ? 'border-blue-600 bg-white'
                            : 'border-slate-200 bg-white/70 hover:bg-white'
                        }`}
                      >
                        <div className="font-semibold text-slate-900 flex items-center justify-between">
                          <span className="truncate">{bm.name}</span>
                          <span className="text-[10px] text-slate-500 tabular-nums shrink-0 ml-1">
                            {bm.samples.length} 题
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">{bm.description}</div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <select
                    value={selectedDatasetId}
                    onChange={(e) => setSelectedDatasetId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                  >
                    {db.datasets.length === 0 ? (
                      <option value="">暂无自有数据集（请先在「数据管理」新建）</option>
                    ) : (
                      db.datasets.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}（{d.samples.length} 条样本 · {d.type.toUpperCase()}）
                        </option>
                      ))
                    )}
                  </select>
                )}
              </div>

              {/* 4. 评分器与裁判配置 */}
              <div className="space-y-3">
                <label className="block font-semibold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" /> 评分引擎与裁判配置
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {EVALUATOR_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEvaluatorType(opt.id)}
                      className={`p-2.5 rounded-lg border text-left cursor-pointer ${
                        evaluatorType === opt.id
                          ? 'border-blue-600 bg-blue-50/40'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-semibold text-slate-900">{opt.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>

                {(evaluatorType === 'llm_judge' || evaluatorType === 'hybrid') && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/50">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">裁判模型（Judge Model）</label>
                      <select
                        value={judgeModelId}
                        onChange={(e) => setJudgeModelId(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                      >
                        {allLanguageModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id} ({m.provider})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">评分准则（Judge Rubric）</label>
                      <textarea
                        rows={3}
                        value={judgeRubric}
                        onChange={(e) => setJudgeRubric(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                )}

                {/* 确定性规则选项 */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl border border-slate-200">
                  <label className="flex items-center gap-2 cursor-pointer sm:col-span-3">
                    <input
                      type="checkbox"
                      checked={requireValidJson}
                      onChange={(e) => setRequireValidJson(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span className="font-medium text-slate-800">强制要求输出可解析为合法 JSON（适用于 Function Calling / 结构化提取）</span>
                  </label>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">必含关键词（逗号分隔）</label>
                    <input
                      type="text"
                      value={requiredKeywordsStr}
                      onChange={(e) => setRequiredKeywordsStr(e.target.value)}
                      placeholder="例如：退货, 7天"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">禁止红线词（逗号分隔）</label>
                    <input
                      type="text"
                      value={forbiddenKeywordsStr}
                      onChange={(e) => setForbiddenKeywordsStr(e.target.value)}
                      placeholder="例如：全网第一, 绝对有效"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">最大输出字数上限</label>
                    <input
                      type="number"
                      min={0}
                      value={maxChars}
                      onChange={(e) => setMaxChars(e.target.value)}
                      placeholder="留空不限制"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* 5. 推理超参与指标权重 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2.5">
                  <label className="block font-semibold text-slate-800">统一推理超参</label>
                  <textarea
                    rows={2}
                    value={systemPrompt}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    placeholder="统一 System Prompt（可选，保证所有候选模型在同一指令下公平对比）"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Temperature</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        max={2}
                        value={temperature}
                        onChange={(e) => setTemperature(Number(e.target.value))}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Max Tokens</label>
                      <input
                        type="number"
                        min={64}
                        max={4096}
                        value={maxTokens}
                        onChange={(e) => setMaxTokens(Number(e.target.value))}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">抽样条数上限</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={sampleLimit}
                        onChange={(e) => setSampleLimit(Number(e.target.value))}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block font-semibold text-slate-800">四维加权打分权重（%）</label>
                  <div className="space-y-2 p-3 rounded-xl border border-slate-200 bg-slate-50/50">
                    {metricWeights.map((mw) => (
                      <div key={mw.key} className="flex items-center justify-between gap-3">
                        <span className="text-slate-700 w-20 shrink-0">{mw.label}</span>
                        <input
                          type="range"
                          min={0}
                          max={60}
                          step={5}
                          value={mw.weight}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setMetricWeights((prev) =>
                              prev.map((item) => (item.key === mw.key ? { ...item, weight: val } : item))
                            );
                          }}
                          className="flex-1 accent-blue-600"
                        />
                        <span className="w-9 text-right font-mono tabular-nums text-slate-700">{mw.weight}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <span className="text-[11px] text-slate-500">
                {runtimeMode === 'production'
                  ? '生产模式：将实时请求上游模型渠道与裁判模型并持久化报告'
                  : 'Demo 本地模式：将在浏览器内执行规则/护栏评测与多模型 A/B 对比，并写入本地存储'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  立即启动评测
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* 评测报告与人工复核抽屉 */}
      {activeReport && (
        <EvaluationReportDrawer
          job={activeReport}
          datasets={db.datasets}
          running={runningEvalId === activeReport.id}
          onClose={() => setActiveReportId(null)}
          onRerun={executeJob}
          onSaveHumanReview={saveEvaluationHumanReview}
          onReflowToDataset={reflowEvaluationCaseToDataset}
        />
      )}
    </div>
  );
}
