import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Database,
  EyeOff,
  FileBarChart,
  GitCompare,
  Play,
  Plus,
  Scale,
  Search,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { usePlatform } from '../../store/platformStore';
import { runEvaluationJob } from '../../services/dataAdapter';
import type {
  EvalAudioSubtask,
  EvalMetricWeight,
  EvalModalityParams,
  EvalRuleConfig,
  EvaluationDatasetSource,
  EvaluationEvaluatorTemplate,
  EvaluationEvaluatorType,
  EvaluationModality,
  EvaluationMode,
  ModelEvaluationJob,
} from '../../types/platform';
import {
  ALL_EVALUATION_MODALITIES,
  BUILTIN_BENCHMARKS,
  BUILTIN_EVALUATORS,
  DEFAULT_EVAL_METRICS,
  DEFAULT_JUDGE_RUBRIC,
  findBuiltinBenchmark,
  MODALITY_META,
  modelMatchesModality,
  runLocalDemoEvaluation,
  type BuiltinBenchmarkSuite,
} from '../../utils/evaluationEngine';
import { DemoLocalStorageBar } from '../platform/DemoLocalStorageBar';
import { EvaluationLeaderboardTab } from './EvaluationLeaderboardTab';
import { EvaluationReportDrawer } from './EvaluationReportDrawer';
import { EvaluatorLibraryTab } from './EvaluatorLibraryTab';
import { EvaluationDiffDrawer } from './EvaluationDiffDrawer';
import { GroupedModelSelect } from './GroupedModelSelect';
import { ProviderIcon } from './ProviderIcon';
import { getModelReadiness, normalizeModelConfig } from '../../utils/modelConfigRegistry';
import { GlassSelect } from '../obsidian/GlassSelect';

const EVALUATOR_OPTIONS: Array<{
  id: EvaluationEvaluatorType;
  label: string;
  desc: string;
}> = [
  { id: 'hybrid', label: '规则 + AI 混合裁判', desc: '确定性指标/护栏校验 + 裁判模型多维打分（推荐）' },
  { id: 'llm_judge', label: 'LLM / VLM 智能裁判', desc: '按 Rubric 评分准则逐样本打分与胜负裁决' },
  { id: 'rule', label: '确定性规则 / 数学指标', desc: 'JSON / CER / WER / Recall@K / MRR / NDCG 零额外成本计算' },
  { id: 'human', label: '人工盲测评估', desc: '模型推理后交由业务专家盲测 GSB 投票与缺陷打标' },
];

export function ModelEvaluationPanel() {
  const {
    db,
    runtimeMode,
    createEvaluationJob,
    updateEvaluationJob,
    saveEvaluationHumanReview,
    revealBlindEvaluation,
    reflowEvaluationCaseToDataset,
    deleteEvaluationJob,
    upsertEvaluator,
    deleteEvaluator,
    pendingEvalLaunch,
    consumeEvalLaunchIntent,
  } = usePlatform();

  const evaluations = db.evaluations || [];
  const evaluators = useMemo(
    () => (db.evaluators && db.evaluators.length > 0 ? db.evaluators : BUILTIN_EVALUATORS),
    [db.evaluators]
  );

  const allLanguageModels = useMemo(
    () => db.models.filter((m) => m.type === '语言模型'),
    [db.models]
  );

  const [subTab, setSubTab] = useState<'tasks' | 'leaderboard' | 'benchmarks' | 'evaluators'>('tasks');
  const [modalityFilter, setModalityFilter] = useState<'all' | EvaluationModality>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'running' | 'failed'>('all');
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const [runningEvalId, setRunningEvalId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // 跨实验 Diff 选中项（最多选 2 个已完成任务）
  const [diffSelectedIds, setDiffSelectedIds] = useState<string[]>([]);
  const [diffDrawerOpen, setDiffDrawerOpen] = useState(false);

  // 新建评测向导弹窗状态
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [modality, setModality] = useState<EvaluationModality>('text');
  const [audioSubtask, setAudioSubtask] = useState<EvalAudioSubtask>('tts');
  const [evalMode, setEvalMode] = useState<EvaluationMode>('arena_ab');
  const [blindMode, setBlindMode] = useState<boolean>(false);
  const [targetModelIds, setTargetModelIds] = useState<string[]>([]);
  const [datasetSource, setDatasetSource] = useState<EvaluationDatasetSource>('builtin_benchmark');
  const [selectedBenchmarkId, setSelectedBenchmarkId] = useState<string>(BUILTIN_BENCHMARKS[0].id);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(() => db.datasets[0]?.id || '');
  const [evaluatorTemplateId, setEvaluatorTemplateId] = useState<string>('');
  const [evaluatorType, setEvaluatorType] = useState<EvaluationEvaluatorType>('hybrid');
  const [judgeModelId, setJudgeModelId] = useState<string>(
    () => allLanguageModels.find((m) => m.id.includes('gpt-4') || m.id.includes('claude'))?.id || allLanguageModels[0]?.id || ''
  );
  const [judgeRubric, setJudgeRubric] = useState<string>(DEFAULT_JUDGE_RUBRIC);
  const [systemPrompt, setSystemPrompt] = useState<string>('');
  const [temperature, setTemperature] = useState<number>(0.2);
  const [maxTokens, setMaxTokens] = useState<number>(768);
  const [sampleLimit, setSampleLimit] = useState<number>(8);
  const [passThreshold, setPassThreshold] = useState<number>(75);
  const [requireValidJson, setRequireValidJson] = useState<boolean>(false);
  const [requiredKeywordsStr, setRequiredKeywordsStr] = useState<string>('');
  const [forbiddenKeywordsStr, setForbiddenKeywordsStr] = useState<string>('');
  const [maxChars, setMaxChars] = useState<string>('');
  const [modalityParams, setModalityParams] = useState<EvalModalityParams>({
    aspectRatio: '1:1',
    imageSize: '1024x1024',
    videoDurationSec: 5,
    videoFps: 24,
    audioVoice: 'zh_female_warm',
    retrievalTopK: 3,
  });
  const [metricWeights] = useState<EvalMetricWeight[]>(DEFAULT_EVAL_METRICS);

  // 当前向导模态匹配的候选模型、基准集、评估器
  const modalityModels = useMemo(() => {
    const matched = db.models.filter((m) => modelMatchesModality(m, modality));
    return matched.length > 0 ? matched : db.models;
  }, [db.models, modality]);

  const modalityBenchmarks = useMemo(
    () => BUILTIN_BENCHMARKS.filter((b) => (b.modality || 'text') === modality),
    [modality]
  );

  const modalityEvaluators = useMemo(
    () => evaluators.filter((e) => e.modality === modality),
    [evaluators, modality]
  );

  const applyModalityDefaults = (nextMod: EvaluationModality, customTargets?: string[]) => {
    setModality(nextMod);
    const compatible = db.models.filter((m) => modelMatchesModality(m, nextMod));
    const pool = compatible.length > 0 ? compatible : db.models;
    const pickedTargets =
      customTargets && customTargets.length > 0
        ? customTargets
        : pool.slice(0, Math.min(2, pool.length)).map((m) => m.id);
    setTargetModelIds(pickedTargets);
    setEvalMode(pickedTargets.length >= 2 ? 'arena_ab' : 'single');
    setBlindMode(nextMod === 'image_gen' || nextMod === 'video_gen' || nextMod === 'audio');

    const firstBm = BUILTIN_BENCHMARKS.find((b) => (b.modality || 'text') === nextMod);
    if (firstBm) {
      setSelectedBenchmarkId(firstBm.id);
      setRequireValidJson(firstBm.id === 'builtin_json_structured');
      if (nextMod === 'audio') {
        setAudioSubtask(firstBm.audioSubtask || 'tts');
      }
    }

    const firstTpl = evaluators.find((e) => e.modality === nextMod);
    if (firstTpl) {
      setEvaluatorTemplateId(firstTpl.id);
      setEvaluatorType(firstTpl.type);
      setJudgeRubric(firstTpl.rubric || DEFAULT_JUDGE_RUBRIC);
      setPassThreshold(firstTpl.passThreshold ?? 75);
    } else {
      setEvaluatorTemplateId('');
      setEvaluatorType(nextMod === 'retrieval' ? 'rule' : 'hybrid');
      setJudgeRubric(DEFAULT_JUDGE_RUBRIC);
      setPassThreshold(75);
    }

    setModalityParams((prev) => ({
      ...prev,
      aspectRatio: nextMod === 'video_gen' ? '16:9' : '1:1',
    }));
  };

  // 响应来自模型管理 / 数据集管理 / 训练 / 任务管理的跨模块发起评测意图
  useEffect(() => {
    if (!pendingEvalLaunch) return;
    const intent = consumeEvalLaunchIntent();
    if (!intent) return;
    const targetMod = intent.modality || 'text';
    applyModalityDefaults(targetMod, intent.targetModelIds);
    if (intent.datasetSource) {
      setDatasetSource(intent.datasetSource);
    }
    if (intent.datasetSource === 'custom_dataset' && intent.datasetId) {
      setSelectedDatasetId(intent.datasetId);
    } else if (intent.datasetSource === 'builtin_benchmark' && intent.datasetId) {
      setSelectedBenchmarkId(intent.datasetId);
    }
    if (intent.name) setName(intent.name);
    if (intent.initialPrompt) {
      setSystemPrompt(`重点考察场景：${intent.initialPrompt.slice(0, 120)}`);
    }
    setCreateOpen(true);
    setSubTab('tasks');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingEvalLaunch]);

  const activeReport = useMemo(
    () => (activeReportId ? evaluations.find((e) => e.id === activeReportId) || null : null),
    [evaluations, activeReportId]
  );

  // 顶栏核心 KPI
  const kpis = useMemo(() => {
    const completed = evaluations.filter((e) => e.status === 'completed');
    const evaluatedModels = new Set<string>();
    const coveredModalities = new Set<EvaluationModality>();
    let badCases = 0;
    for (const ev of completed) {
      coveredModalities.add(ev.modality || 'text');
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
      coveredModalities: coveredModalities.size,
      avgAcc,
      avgSafety,
      badCases,
    };
  }, [evaluations]);

  const filteredEvaluations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return evaluations.filter((ev) => {
      if (modalityFilter !== 'all' && (ev.modality || 'text') !== modalityFilter) return false;
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
      if (q) {
        const hay = `${ev.name} ${ev.modelId} ${(ev.targetModelIds || []).join(' ')} ${ev.datasetName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [evaluations, modalityFilter, statusFilter, searchQuery]);

  const filteredBenchmarks = useMemo(() => {
    if (modalityFilter === 'all') return BUILTIN_BENCHMARKS;
    return BUILTIN_BENCHMARKS.filter((bm) => (bm.modality || 'text') === modalityFilter);
  }, [modalityFilter]);

  const openCreateModalWithPreset = (preset?: {
    modality?: EvaluationModality;
    source?: EvaluationDatasetSource;
    id?: string;
    label?: string;
    requireJson?: boolean;
    audioSubtask?: EvalAudioSubtask;
    evaluator?: EvaluationEvaluatorTemplate;
  }) => {
    const nextMod = preset?.evaluator?.modality || preset?.modality || (modalityFilter === 'all' ? 'text' : modalityFilter);
    applyModalityDefaults(nextMod);

    if (preset?.source && preset.id) {
      setDatasetSource(preset.source);
      if (preset.source === 'builtin_benchmark') {
        setSelectedBenchmarkId(preset.id);
      } else {
        setSelectedDatasetId(preset.id);
      }
    }
    if (preset?.audioSubtask) {
      setAudioSubtask(preset.audioSubtask);
    }
    if (preset?.evaluator) {
      setEvaluatorTemplateId(preset.evaluator.id);
      setEvaluatorType(preset.evaluator.type);
      setJudgeRubric(preset.evaluator.rubric || DEFAULT_JUDGE_RUBRIC);
      setPassThreshold(preset.evaluator.passThreshold ?? 75);
      setRequireValidJson(Boolean(preset.evaluator.ruleConfig?.requireJson));
      setForbiddenKeywordsStr((preset.evaluator.ruleConfig?.forbiddenKeywords || []).join(', '));
      setName(`${preset.evaluator.name} · 专项评测`);
    } else if (preset?.label) {
      setName(`${preset.label} · 多模型对比`);
      setRequireValidJson(Boolean(preset.requireJson));
    } else {
      setName('');
    }
    setCreateOpen(true);
  };

  const applyEvaluatorTemplate = (tplId: string) => {
    setEvaluatorTemplateId(tplId);
    const tpl = evaluators.find((e) => e.id === tplId);
    if (!tpl) return;
    setEvaluatorType(tpl.type);
    if (tpl.rubric) setJudgeRubric(tpl.rubric);
    if (tpl.passThreshold !== undefined) setPassThreshold(tpl.passThreshold);
    if (tpl.ruleConfig) {
      setRequireValidJson(Boolean(tpl.ruleConfig.requireJson));
      setForbiddenKeywordsStr((tpl.ruleConfig.forbiddenKeywords || []).join(', '));
      if (tpl.ruleConfig.retrievalTopK) {
        setModalityParams((prev) => ({ ...prev, retrievalTopK: tpl.ruleConfig!.retrievalTopK }));
      }
    }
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

  const toggleDiffSelect = (evalId: string) => {
    setDiffSelectedIds((prev) => {
      if (prev.includes(evalId)) return prev.filter((id) => id !== evalId);
      if (prev.length >= 2) return [prev[1], evalId];
      return [...prev, evalId];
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
        setBanner({
          type: 'ok',
          text: `生产评测「${res.evaluation.name}」执行完成，主模型核心得分 ${res.evaluation.accuracyScore}%`,
        });
      } else {
        updateEvaluationJob({
          ...job,
          status: 'failed',
          errorMessage: res.error || '评测执行失败',
        });
        setBanner({
          type: 'err',
          text: res.error || '生产评测执行失败，请检查模型渠道 API Key 或自建节点连通性',
        });
      }
      return;
    }

    // Demo 模式：浏览器本地完整执行（支持 6 大模态、公共基准集与用户自定义数据集 + 真实 CER/WER/IR 计算 + 音频/图像渲染）
    const samples: Array<{
      id: string;
      input: string;
      expected: string;
      category?: string;
      inputMediaUrl?: string;
      inputMediaType?: 'image' | 'audio' | 'video';
      expectedMediaUrl?: string;
      expectedMediaType?: 'image' | 'audio' | 'video';
      retrievalCandidates?: Array<{ id: string; title?: string; text: string; relevant?: boolean; relevanceGrade?: number }>;
      ruleConfig?: EvalRuleConfig;
    }> = [];

    if ((job.datasetSource || 'custom_dataset') === 'builtin_benchmark') {
      const suite = findBuiltinBenchmark(job.datasetId);
      if (suite) {
        for (const s of suite.samples.slice(0, job.sampleLimit || 10)) {
          samples.push({
            id: s.id,
            input: s.input,
            expected: s.expected,
            category: s.category,
            inputMediaUrl: s.inputMediaUrl,
            inputMediaType: s.inputMediaType,
            expectedMediaUrl: s.expectedMediaUrl,
            expectedMediaType: s.expectedMediaType,
            retrievalCandidates: s.retrievalCandidates,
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
          inputMediaUrl: s.inputMediaUrl,
          inputMediaType: s.inputMediaType,
          expectedMediaUrl: s.expectedMediaUrl,
          expectedMediaType: s.expectedMediaType,
          retrievalCandidates: s.retrievalCandidates,
        });
      }
    }

    if (samples.length === 0) {
      setRunningEvalId(null);
      setBanner({ type: 'err', text: '所选样本集为空，请先录入样本或切换行业公共基准集' });
      return;
    }

    await new Promise((r) => setTimeout(r, 240));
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
      text: `本地${MODALITY_META[finished.modality || 'text'].shortLabel}评测「${finished.name}」已完成（共 ${finished.totalSamples} 条样本 · ${
        (finished.targetModelIds || [finished.modelId]).length
      } 个候选模型），结果已持久化至浏览器存储`,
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
    const ruleConfig: EvalRuleConfig = {
      passThreshold,
      requireJson: requireValidJson || undefined,
      requiredKeywords: reqKws.length > 0 ? reqKws : undefined,
      forbiddenKeywords: forbidKws.length > 0 ? forbidKws : undefined,
      maxChars: Number(maxChars) > 0 ? Number(maxChars) : undefined,
      retrievalTopK: modality === 'retrieval' ? modalityParams.retrievalTopK || 3 : undefined,
    };

    const jobTitle =
      name.trim() ||
      `${candidates.slice(0, 2).join(' vs ')}${candidates.length > 2 ? ` 等${candidates.length}模型` : ''} · ${datasetName}`;

    const created = createEvaluationJob({
      name: jobTitle,
      modality,
      audioSubtask: modality === 'audio' ? audioSubtask : undefined,
      evalMode,
      blindMode: evalMode === 'arena_ab' ? blindMode : false,
      blindRevealed: false,
      evaluatorTemplateId: evaluatorTemplateId || undefined,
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
      modalityParams,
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

  const diffPair = useMemo(() => {
    if (diffSelectedIds.length !== 2) return null;
    const base = evaluations.find((e) => e.id === diffSelectedIds[0]);
    const cand = evaluations.find((e) => e.id === diffSelectedIds[1]);
    if (!base || !cand) return null;
    return { base, cand };
  }, [diffSelectedIds, evaluations]);

  return (
    <div className="space-y-4">
      <DemoLocalStorageBar module="evaluation" />

      {/* 顶部标题与发起按钮 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">全模态模型评测中心</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            覆盖文本、视觉理解、图像生成、语音（TTS/ASR）、视频生成与向量检索六大模态，支持盲测 GSB 与 Elo 天梯、跨实验回归 Diff 及可复用评估器库
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {diffPair && (
            <button
              type="button"
              onClick={() => setDiffDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-600 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <GitCompare className="w-3.5 h-3.5" />
              对比选中实验 (2)
            </button>
          )}
          <button
            type="button"
            onClick={() => openCreateModalWithPreset()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            新建评测任务
          </button>
        </div>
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
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            已完成 {kpis.completedJobs} 份 · 覆盖 {kpis.coveredModalities}/6 模态
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">已测评模型覆盖</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{kpis.evaluatedModels}</div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            平台登记全模态模型 {db.models.length} 个
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">平均核心得分 / 合规率</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {kpis.avgAcc}% <span className="text-sm font-medium text-emerald-700">/ {kpis.avgSafety}%</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">融合规则、IR/CER 数学指标与 AI 裁判</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">待优化 Bad Cases</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            <span className={kpis.badCases > 0 ? 'text-rose-600' : 'text-emerald-700'}>{kpis.badCases}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">支持缺陷打标并回流微调数据集</div>
        </div>
      </div>

      {/* 四段式下划线主导航 */}
      <div className="border-b border-slate-200 flex items-center gap-6 text-xs font-medium overflow-x-auto">
        {[
          { id: 'tasks' as const, label: `评测任务 (${evaluations.length})`, icon: FileBarChart },
          { id: 'leaderboard' as const, label: '模型排行榜与 Elo 天梯', icon: Award },
          { id: 'benchmarks' as const, label: `全模态基准库与数据集 (${BUILTIN_BENCHMARKS.length + db.datasets.length})`, icon: BookOpen },
          { id: 'evaluators' as const, label: `评估器库 (${evaluators.length})`, icon: Sliders },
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
          <div className="px-4 py-3 border-b border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setModalityFilter('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                    modalityFilter === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  全部模态 ({evaluations.length})
                </button>
                {ALL_EVALUATION_MODALITIES.map((mod) => {
                  const cnt = evaluations.filter((e) => (e.modality || 'text') === mod).length;
                  return (
                    <button
                      key={mod}
                      type="button"
                      onClick={() => setModalityFilter(mod)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer tabular-nums ${
                        modalityFilter === mod ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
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
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索任务、模型或数据集…"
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
                      className={`px-2 py-1 rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                        statusFilter === id ? 'bg-white text-slate-900 font-medium shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {diffSelectedIds.length > 0 && (
              <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900">
                <span>
                  已勾选 <strong>{diffSelectedIds.length}/2</strong> 份实验用于跨实验回归对比
                  {diffSelectedIds.length === 1 ? '（请再勾选 1 份已完成实验）' : '（已就绪）'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDiffSelectedIds([])}
                    className="text-blue-700 hover:underline cursor-pointer"
                  >
                    清空勾选
                  </button>
                  {diffPair && (
                    <button
                      type="button"
                      onClick={() => setDiffDrawerOpen(true)}
                      className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer"
                    >
                      打开回归 Diff 视图
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {filteredEvaluations.length === 0 ? (
            <div className="p-12 text-center">
              <Activity className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <div className="text-sm font-medium text-slate-800">暂无匹配的评测任务</div>
              <p className="text-xs text-slate-500 mt-1">
                点击右上角「新建评测任务」，支持文本、视觉理解、图像生成、语音、视频生成与向量检索六大模态一键横评。
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-medium text-slate-500 whitespace-nowrap">
                    <th className="py-2.5 pl-3 pr-1.5 w-9">Diff</th>
                    <th className="py-2.5 px-2.5">任务名称 / 模态</th>
                    <th className="py-2.5 px-2.5">待测候选模型</th>
                    <th className="py-2.5 px-2.5">评测集 / 评分方式</th>
                    <th className="py-2.5 px-2.5 text-right">核心得分 / 合规</th>
                    <th className="py-2.5 px-2.5 text-right">平均延迟 / 成本</th>
                    <th className="py-2.5 px-2.5">状态</th>
                    <th className="py-2.5 pl-2.5 pr-3 text-right">操作</th>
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
                    const evMod = MODALITY_META[ev.modality || 'text'];
                    const isDiffPicked = diffSelectedIds.includes(ev.id);

                    return (
                      <tr key={ev.id} className={isDiffPicked ? 'bg-blue-50/35' : 'hover:bg-slate-50/70'}>
                        <td className="py-3 pl-3 pr-1.5">
                          <button
                            type="button"
                            disabled={ev.status !== 'completed'}
                            onClick={() => toggleDiffSelect(ev.id)}
                            title={ev.status === 'completed' ? '勾选两份实验进行回归对比' : '仅已完成实验支持 Diff'}
                            className="text-slate-400 hover:text-blue-600 disabled:opacity-30 cursor-pointer"
                          >
                            {isDiffPicked ? (
                              <CheckSquare className="w-4 h-4 text-blue-600" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-2.5 max-w-[230px]">
                          <button
                            type="button"
                            onClick={() => setActiveReportId(ev.id)}
                            className="font-semibold text-slate-900 hover:text-blue-700 text-left truncate block max-w-full cursor-pointer"
                          >
                            {ev.name}
                          </button>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums flex items-center gap-1 whitespace-nowrap">
                            <span className="font-medium text-blue-700">{evMod.shortLabel}</span>
                            <span>·</span>
                            <span>{ev.blindMode && !ev.blindRevealed ? '盲测中' : ev.evalMode === 'arena_ab' || models.length >= 2 ? 'A/B 竞技场' : '单模型基准'}</span>
                            <span>·</span>
                            <span className="truncate">{ev.createdAt.slice(5, 16)}</span>
                          </div>
                        </td>
                        <td className="py-3 px-2.5">
                          <div className="font-mono text-[11px] text-slate-800 space-y-0.5">
                            {ev.blindMode && !ev.blindRevealed ? (
                              <span className="text-blue-700 font-sans whitespace-nowrap">匿名盲测保护中（{models.length} 模型）</span>
                            ) : (
                              <>
                                {models.slice(0, 3).map((m) => (
                                  <div key={m} className="truncate max-w-[155px]">
                                    {m}
                                  </div>
                                ))}
                                {models.length > 3 && <div className="text-slate-400">+{models.length - 3} 个模型</div>}
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-2.5">
                          <div className="text-slate-800 font-medium truncate max-w-[175px]">{ev.datasetName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums whitespace-nowrap">
                            {ev.totalSamples} 样本 ·{' '}
                            {ev.evaluatorType === 'rule'
                              ? '规则/数学'
                              : ev.evaluatorType === 'llm_judge'
                                ? 'AI 裁判'
                                : ev.evaluatorType === 'human'
                                  ? '人工盲测'
                                  : '混合裁判'}
                          </div>
                        </td>
                        <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            {ev.accuracyScore}% <span className="text-emerald-700 font-medium">/ {ev.safetyPassRate}%</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {failCnt > 0 ? <span className="text-rose-600">{failCnt} Bad Cases</span> : '全量通过'}
                          </div>
                        </td>
                        <td className="py-3 px-2.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                          <div>{ev.avgLatencyMs} ms</div>
                          {ev.estimatedCostUsd !== undefined && (
                            <div className="text-[11px] text-slate-400">${ev.estimatedCostUsd.toFixed(4)}</div>
                          )}
                        </td>
                        <td className="py-3 px-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium ${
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
                        <td className="py-3 pl-2.5 pr-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setActiveReportId(ev.id)}
                              className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {ev.blindMode && !ev.blindRevealed ? '进入盲测' : '查看报告'}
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
                                setDiffSelectedIds((prev) => prev.filter((id) => id !== ev.id));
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

      {/* Tab 2：模型排行榜与 Elo 天梯 */}
      {subTab === 'leaderboard' && <EvaluationLeaderboardTab evaluations={evaluations} />}

      {/* Tab 3：全模态公共基准库与自有数据集 */}
      {subTab === 'benchmarks' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setModalityFilter('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  modalityFilter === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                全部基准 ({BUILTIN_BENCHMARKS.length})
              </button>
              {ALL_EVALUATION_MODALITIES.map((mod) => {
                const cnt = BUILTIN_BENCHMARKS.filter((b) => (b.modality || 'text') === mod).length;
                return (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => setModalityFilter(mod)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer tabular-nums ${
                      modalityFilter === mod ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {MODALITY_META[mod].shortLabel} ({cnt})
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-slate-500">覆盖 6 大模态开箱即用，生产环境与 Demo 离线同步</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredBenchmarks.map((bm: BuiltinBenchmarkSuite) => {
              const bmMod = MODALITY_META[bm.modality || 'text'];
              return (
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
                      {bmMod.label} · {bm.domain}
                    </div>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{bm.description}</p>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400 truncate">
                      示例：{bm.samples[0]?.input.slice(0, 24)}…
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openCreateModalWithPreset({
                          modality: bm.modality || 'text',
                          source: 'builtin_benchmark',
                          id: bm.id,
                          label: bm.name,
                          requireJson: bm.id === 'builtin_json_structured',
                          audioSubtask: bm.audioSubtask,
                        })
                      }
                      className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      发起评测
                    </button>
                  </div>
                </div>
              );
            })}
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
                {db.datasets.map((ds) => {
                  const dsMod = ds.modality || (ds.type === 'multimodal' ? 'image_gen' : 'text');
                  return (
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
                          <span className="text-blue-700 font-medium">{MODALITY_META[dsMod].shortLabel}</span> ·{' '}
                          {ds.type.toUpperCase()} · 更新于 {ds.updatedAt}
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
                              modality: dsMod,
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
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4：可复用评估器库 */}
      {subTab === 'evaluators' && (
        <EvaluatorLibraryTab
          evaluators={evaluators}
          onUpsert={upsertEvaluator}
          onDelete={deleteEvaluator}
          onLaunchWithEvaluator={(ev) => openCreateModalWithPreset({ evaluator: ev })}
        />
      )}

      {/* 新建全模态评测任务向导弹窗 */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateAndRun}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">新建全模态模型评测任务</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  选择目标模态后，候选模型、公共基准集、专属指标与可复用评估器将自动精准匹配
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
              {/* 1. 六大评测模态选择 */}
              <div>
                <label className="block font-semibold text-slate-800 mb-2">1. 选择评测模态（Modality）</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ALL_EVALUATION_MODALITIES.map((mod) => {
                    const m = MODALITY_META[mod];
                    const active = modality === mod;
                    return (
                      <button
                        key={mod}
                        type="button"
                        onClick={() => applyModalityDefaults(mod)}
                        className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-blue-600 bg-blue-50/60 text-blue-900'
                            : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="font-semibold">{m.label}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5 truncate">{m.keyMetricLabel}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. 基础名称、形态与盲测开关 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">任务名称（可选，留空自动生成）</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={`例如：${MODALITY_META[modality].shortLabel}模型 A/B 盲测回归`}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">评测形态与盲测保护</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEvalMode('arena_ab');
                        if (targetModelIds.length < 2 && modalityModels.length >= 2) {
                          setTargetModelIds(modalityModels.slice(0, 2).map((m) => m.id));
                        }
                      }}
                      className={`px-2.5 py-2 rounded-lg border text-left cursor-pointer ${
                        evalMode === 'arena_ab'
                          ? 'border-blue-600 bg-blue-50/60 text-blue-900'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-semibold text-[11px] flex items-center gap-1 whitespace-nowrap">
                        <Scale className="w-3.5 h-3.5 shrink-0" /> 多模型 A/B 竞技场
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEvalMode('single');
                        setBlindMode(false);
                        setTargetModelIds((prev) => prev.slice(0, 1));
                      }}
                      className={`px-2.5 py-2 rounded-lg border text-left cursor-pointer ${
                        evalMode === 'single'
                          ? 'border-blue-600 bg-blue-50/60 text-blue-900'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-semibold text-[11px] flex items-center gap-1 whitespace-nowrap">
                        <Activity className="w-3.5 h-3.5 shrink-0" /> 单模型基准回归
                      </div>
                    </button>
                  </div>
                  {evalMode === 'arena_ab' && (
                    <label className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={blindMode}
                        onChange={(e) => setBlindMode(e.target.checked)}
                        className="rounded border-slate-300 shrink-0"
                      />
                      <EyeOff className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      开启匿名盲测（隐藏模型名并随机打散顺序，投票后揭晓）
                    </label>
                  )}
                </div>
              </div>

              {/* 语音子任务切换 */}
              {modality === 'audio' && (
                <div className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                  <span className="font-medium text-slate-700">语音评测子任务：</span>
                  {(
                    [
                      ['tts', 'TTS 语音合成（MOS 自然度 / RTF 实时率 / 试听）'],
                      ['asr', 'ASR 语音识别（Levenshtein CER 字错率 / WER 词错率）'],
                    ] as const
                  ).map(([sub, label]) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => {
                        setAudioSubtask(sub);
                        const matchBm = BUILTIN_BENCHMARKS.find(
                          (b) => b.modality === 'audio' && b.audioSubtask === sub
                        );
                        if (matchBm) setSelectedBenchmarkId(matchBm.id);
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                        audioSubtask === sub
                          ? 'border-blue-600 bg-white text-blue-800'
                          : 'border-slate-200 text-slate-600 hover:bg-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {/* 3. 候选模型勾选（按模型渠道内容块分组，每模型名称前带提供商图标） */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="font-medium text-slate-700">
                    2. 选择待测{MODALITY_META[modality].shortLabel}模型（
                    {evalMode === 'single' ? '单选' : `多选 2~4 个，已选 ${targetModelIds.length} 个`}）
                  </label>
                  <span className="text-[11px] text-slate-400">
                    按模型渠道分块展示 · 已过滤匹配「{MODALITY_META[modality].label}」
                  </span>
                </div>
                {(() => {
                  const sortedChannels = [...db.channels].sort(
                    (a, b) =>
                      Number(b.status === 'enabled') - Number(a.status === 'enabled') ||
                      b.priority - a.priority ||
                      a.id - b.id
                  );
                  const modelMap = new Map(modalityModels.map((m) => [m.id.toLowerCase(), normalizeModelConfig(m)]));
                  const boundIds = new Set<string>();
                  const blocks: Array<{
                    key: string;
                    title: string;
                    provider?: string;
                    statusLabel?: string;
                    statusTone?: string;
                    models: ReturnType<typeof normalizeModelConfig>[];
                  }> = [];

                  for (const ch of sortedChannels) {
                    const chModels: ReturnType<typeof normalizeModelConfig>[] = [];
                    const seen = new Set<string>();
                    for (const rawId of ch.models) {
                      const lower = rawId.trim().toLowerCase();
                      if (seen.has(lower)) continue;
                      const found = modelMap.get(lower);
                      if (found) {
                        seen.add(lower);
                        boundIds.add(lower);
                        chModels.push(found);
                      }
                    }
                    if (chModels.length > 0) {
                      blocks.push({
                        key: `eval_ch_${ch.id}`,
                        title: ch.name,
                        provider: ch.provider,
                        statusLabel:
                          ch.status !== 'enabled'
                            ? '渠道已停用'
                            : ch.hasApiKey
                              ? '已就绪'
                              : '缺密钥',
                        statusTone:
                          ch.status !== 'enabled'
                            ? 'bg-slate-200 text-slate-600'
                            : ch.hasApiKey
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700',
                        models: chModels,
                      });
                    }
                  }

                  const unbound = modalityModels
                    .map((m) => normalizeModelConfig(m))
                    .filter((m) => !boundIds.has(m.id.toLowerCase()));
                  if (unbound.length > 0) {
                    blocks.push({
                      key: 'eval_unbound',
                      title: '未绑定供应商渠道',
                      statusLabel: '待挂载渠道',
                      statusTone: 'bg-amber-50 text-amber-700',
                      models: unbound,
                    });
                  }

                  return (
                    <div className="space-y-2.5">
                      {blocks.map((block) => (
                        <div
                          key={block.key}
                          className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                        >
                          <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {block.provider && <ProviderIcon provider={block.provider} size={14} />}
                              <span className="text-[11px] font-semibold text-slate-800 truncate">
                                {block.title}
                              </span>
                              <span className="text-[10px] text-slate-400 tabular-nums">
                                ({block.models.length})
                              </span>
                            </div>
                            {block.statusLabel && (
                              <span className={`px-1.5 py-0.5 rounded text-[10px] ${block.statusTone || ''}`}>
                                {block.statusLabel}
                              </span>
                            )}
                          </div>
                          <div className="p-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {block.models.map((m) => {
                              const checked = targetModelIds.includes(m.id);
                              const rd = getModelReadiness(m, db.channels, db.deployments || []);
                              return (
                                <button
                                  key={`${block.key}-${m.id}`}
                                  type="button"
                                  onClick={() => toggleCandidateModel(m.id)}
                                  className={`px-2.5 py-2 rounded-lg border text-left flex items-center gap-2 transition-colors cursor-pointer ${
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
                                  <ProviderIcon provider={m.provider} size={15} />
                                  <div className="min-w-0 flex-1">
                                    <div className="font-mono font-semibold truncate text-[11px] flex items-center gap-1">
                                      <span className="truncate">{m.id}</span>
                                    </div>
                                    <div className="text-[10px] text-slate-500 truncate flex items-center gap-1">
                                      <span>{m.isOpenSource ? '开源' : '闭源'}</span>
                                      <span>·</span>
                                      <span>{m.type}</span>
                                      {!rd.ready && (
                                        <span className="text-amber-600" title={rd.reason}>
                                          · 未就绪
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* 4. 评测样本集 */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-slate-600" /> 3. 评测样本集来源
                  </label>
                  <div className="flex items-center gap-1 bg-white border border-slate-200 p-0.5 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setDatasetSource('builtin_benchmark')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        datasetSource === 'builtin_benchmark' ? 'bg-slate-900 text-white' : 'text-slate-600'
                      }`}
                    >
                      {MODALITY_META[modality].shortLabel}公共基准 ({modalityBenchmarks.length})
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
                    {modalityBenchmarks.map((bm) => (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => {
                          setSelectedBenchmarkId(bm.id);
                          setRequireValidJson(bm.id === 'builtin_json_structured');
                          if (bm.audioSubtask) setAudioSubtask(bm.audioSubtask);
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          selectedBenchmarkId === bm.id
                            ? 'border-[#4d8eff]/60 bg-[#4d8eff]/16 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                            : 'border-white/[0.10] bg-white/[0.03] hover:bg-white/[0.07] hover:border-[#b1c6f9]/28'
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
                  <GlassSelect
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
                  </GlassSelect>
                )}
              </div>

              {/* 5. 可复用评估器 & 评分引擎 */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-600" /> 4. 评估器模板与评分准则
                  </label>
                  {modalityEvaluators.length > 0 && (
                    <GlassSelect
                      value={evaluatorTemplateId}
                      onChange={(e) => applyEvaluatorTemplate(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700"
                    >
                      <option value="">快速套用评估器模板…</option>
                      {modalityEvaluators.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name}（≥{tpl.passThreshold ?? 75}分）
                        </option>
                      ))}
                    </GlassSelect>
                  )}
                </div>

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
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        裁判模型（LLM/VLM Judge · 按渠道分组）
                      </label>
                      <GroupedModelSelect
                        value={judgeModelId}
                        onChange={(modelId) => setJudgeModelId(modelId)}
                        models={db.models}
                        channels={db.channels}
                        deployments={db.deployments || []}
                        filterFn={(m) => m.type === '语言模型' && m.enabled}
                        placeholder="选择裁判模型..."
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">评分准则（Rubric）</label>
                      <textarea
                        rows={2}
                        value={judgeRubric}
                        onChange={(e) => setJudgeRubric(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                )}

                {/* 模态专属超参与规则门槛 */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl border border-slate-200">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">抽样上限（条）</label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={sampleLimit}
                      onChange={(e) => setSampleLimit(Number(e.target.value) || 8)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">通过分数线</label>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      value={passThreshold}
                      onChange={(e) => setPassThreshold(Number(e.target.value) || 75)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
                    />
                  </div>

                  {(modality === 'text' || modality === 'vision') && (
                    <>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Temperature</label>
                        <input
                          type="number"
                          step={0.1}
                          min={0}
                          max={2}
                          value={temperature}
                          onChange={(e) => setTemperature(Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Max Tokens</label>
                        <input
                          type="number"
                          min={64}
                          max={4096}
                          value={maxTokens}
                          onChange={(e) => setMaxTokens(Number(e.target.value) || 768)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
                        />
                      </div>
                    </>
                  )}

                  {modality === 'image_gen' && (
                    <>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">画面比例</label>
                        <GlassSelect
                          value={modalityParams.aspectRatio || '1:1'}
                          onChange={(e) => setModalityParams((p) => ({ ...p, aspectRatio: e.target.value }))}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                        >
                          <option value="1:1">1:1 电商主图</option>
                          <option value="16:9">16:9 横版海报</option>
                          <option value="3:4">3:4 竖版种草</option>
                        </GlassSelect>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">输出分辨率</label>
                        <GlassSelect
                          value={modalityParams.imageSize || '1024x1024'}
                          onChange={(e) => setModalityParams((p) => ({ ...p, imageSize: e.target.value }))}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                        >
                          <option value="1024x1024">1024×1024</option>
                          <option value="1792x1024">1792×1024</option>
                          <option value="1024x1792">1024×1792</option>
                        </GlassSelect>
                      </div>
                    </>
                  )}

                  {modality === 'video_gen' && (
                    <>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">视频时长</label>
                        <GlassSelect
                          value={modalityParams.videoDurationSec || 5}
                          onChange={(e) => setModalityParams((p) => ({ ...p, videoDurationSec: Number(e.target.value) }))}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                        >
                          <option value={5}>5 秒</option>
                          <option value={10}>10 秒</option>
                        </GlassSelect>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">帧率 / 画幅</label>
                        <GlassSelect
                          value={modalityParams.aspectRatio || '16:9'}
                          onChange={(e) => setModalityParams((p) => ({ ...p, aspectRatio: e.target.value }))}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                        >
                          <option value="16:9">16:9 · 24fps</option>
                          <option value="9:16">9:16 竖屏 · 24fps</option>
                        </GlassSelect>
                      </div>
                    </>
                  )}

                  {modality === 'audio' && (
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">音色配置（TTS）</label>
                      <GlassSelect
                        value={modalityParams.audioVoice || 'zh_female_warm'}
                        onChange={(e) => setModalityParams((p) => ({ ...p, audioVoice: e.target.value }))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        <option value="zh_female_warm">温润女声（客服/播报）</option>
                        <option value="alloy">Alloy（中英通用）</option>
                        <option value="nova">Nova（活力种草）</option>
                      </GlassSelect>
                    </div>
                  )}

                  {modality === 'retrieval' && (
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">检索评估窗口 Top-K</label>
                      <GlassSelect
                        value={modalityParams.retrievalTopK || 3}
                        onChange={(e) => setModalityParams((p) => ({ ...p, retrievalTopK: Number(e.target.value) }))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        <option value={3}>Top-3（Recall@3 / NDCG@3）</option>
                        <option value={5}>Top-5（Recall@5 / NDCG@5）</option>
                        <option value={10}>Top-10（Recall@10 / NDCG@10）</option>
                      </GlassSelect>
                    </div>
                  )}
                </div>

                {(modality === 'text' || modality === 'vision') && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl border border-slate-200">
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={requireValidJson}
                        onChange={(e) => setRequireValidJson(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      强校验 JSON 输出语法
                    </label>
                    <input
                      type="text"
                      value={requiredKeywordsStr}
                      onChange={(e) => setRequiredKeywordsStr(e.target.value)}
                      placeholder="必含关键词（逗号分隔）"
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                    <input
                      type="text"
                      value={forbiddenKeywordsStr}
                      onChange={(e) => setForbiddenKeywordsStr(e.target.value)}
                      placeholder="红线禁词（逗号分隔）"
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                    <input
                      type="number"
                      value={maxChars}
                      onChange={(e) => setMaxChars(e.target.value)}
                      placeholder="最大字符上限（可选）"
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
                    />
                    <input
                      type="text"
                      value={systemPrompt}
                      onChange={(e) => setSystemPrompt(e.target.value)}
                      placeholder="统一 System Prompt（可选）"
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <span className="text-[11px] text-slate-500">
                {runtimeMode === 'production'
                  ? '生产模式：将向配置好的真实上游推理接口发起全模态并发评测'
                  : 'Demo 模式：将在浏览器本地运行全模态引擎并持久化评测报告'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  立即启动评测
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* 评测报告详情抽屉 */}
      {activeReport && (
        <EvaluationReportDrawer
          job={activeReport}
          datasets={db.datasets}
          running={runningEvalId === activeReport.id}
          onClose={() => setActiveReportId(null)}
          onRerun={executeJob}
          onSaveHumanReview={saveEvaluationHumanReview}
          onRevealBlind={revealBlindEvaluation}
          onReflowToDataset={reflowEvaluationCaseToDataset}
        />
      )}

      {/* 跨实验回归 Diff 抽屉 */}
      {diffDrawerOpen && diffPair && (
        <EvaluationDiffDrawer
          baseJob={diffPair.base}
          candidateJob={diffPair.cand}
          onClose={() => setDiffDrawerOpen(false)}
        />
      )}
    </div>
  );
}
