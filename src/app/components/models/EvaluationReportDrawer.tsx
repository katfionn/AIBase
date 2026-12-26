import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  EyeOff,
  FileText,
  Film,
  Maximize2,
  Play,
  Scale,
  Search,
  Sparkles,
  Tag,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Dataset,
  EvalGsbVerdict,
  EvalModelOutput,
  ModelEvaluationCase,
  ModelEvaluationJob,
} from '../../types/platform';
import {
  buildBlindOrder,
  exportEvaluationToCsv,
  exportEvaluationToMarkdown,
  MODALITY_META,
  resolveEvalAssetUrl,
  sanitizeMediaUrl,
} from '../../utils/evaluationEngine';
import { GlassSelect } from '../obsidian/GlassSelect';

interface EvaluationReportDrawerProps {
  job: ModelEvaluationJob;
  datasets: Dataset[];
  running: boolean;
  onClose: () => void;
  onRerun: (job: ModelEvaluationJob) => void;
  onSaveHumanReview: (
    evalId: string,
    payload: {
      caseId?: string;
      verdict?: 'pass' | 'fail' | 'needs_fix';
      preferredModelId?: string;
      gsbVerdict?: EvalGsbVerdict;
      blindVoted?: boolean;
      defectTags?: string[];
      score?: number;
      correctedAnswer?: string;
      note?: string;
      revealBlind?: boolean;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  onRevealBlind: (evalId: string) => Promise<{ ok: boolean; error?: string }>;
  onReflowToDataset: (
    evalId: string,
    caseId: string,
    datasetId: string,
    override?: { output?: string; rejectedOutput?: string; quality?: 'gold' | 'verified' | 'needs_review' }
  ) => boolean;
}

const CHART_COLORS = ['#2563eb', '#059669', '#d97706', '#7c3aed'];
const BLIND_LABELS = ['匿名模型 A', '匿名模型 B', '匿名模型 C', '匿名模型 D'];

const EVALUATOR_LABELS: Record<string, string> = {
  rule: '确定性数学 / 规则校验',
  llm_judge: 'LLM / VLM 智能裁判',
  hybrid: '规则 + AI 混合裁判',
  human: '人工盲测评估',
};

function downloadText(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function renderModalityMetricStrip(out: EvalModelOutput, modality: string): string[] {
  const m = out.modalityMetrics;
  if (!m) return [];
  const items: string[] = [];
  if (modality === 'image_gen') {
    if (m.semanticCoverage !== undefined) items.push(`Gecko语义 ${m.semanticCoverage}%`);
    if (m.aestheticScore !== undefined) items.push(`美学 ${m.aestheticScore}`);
    if (m.textRenderScore !== undefined) items.push(`文字渲染 ${m.textRenderScore}`);
    if (m.clipScore !== undefined) items.push(`CLIP ${m.clipScore}`);
  } else if (modality === 'audio') {
    if (m.mosScore !== undefined) items.push(`MOS ${m.mosScore}/5`);
    if (m.cer !== undefined) items.push(`CER ${m.cer}%`);
    if (m.wer !== undefined) items.push(`WER ${m.wer}%`);
    if (m.rtf !== undefined) items.push(`RTF ${m.rtf}`);
  } else if (modality === 'video_gen') {
    if (m.temporalConsistency !== undefined) items.push(`时序一致 ${m.temporalConsistency}`);
    if (m.motionQuality !== undefined) items.push(`动作流畅 ${m.motionQuality}`);
    if (m.physicsPlausibility !== undefined) items.push(`物理合理 ${m.physicsPlausibility}`);
  } else if (modality === 'retrieval') {
    if (m.recallAtK !== undefined) items.push(`Recall@K ${m.recallAtK}%`);
    if (m.mrr !== undefined) items.push(`MRR ${m.mrr}`);
    if (m.ndcgAtK !== undefined) items.push(`NDCG@K ${m.ndcgAtK}%`);
    if (m.precisionAt1 !== undefined) items.push(`P@1 ${m.precisionAt1}%`);
  } else if (modality === 'vision') {
    if (m.ocrAccuracy !== undefined) items.push(`OCR精度 ${m.ocrAccuracy}%`);
    if (m.hallucinationRate !== undefined) items.push(`幻觉率 ${m.hallucinationRate}%`);
  }
  return items;
}

export function EvaluationReportDrawer({
  job,
  datasets,
  running,
  onClose,
  onRerun,
  onSaveHumanReview,
  onRevealBlind,
  onReflowToDataset,
}: EvaluationReportDrawerProps) {
  const modality = job.modality || 'text';
  const modMeta = MODALITY_META[modality];

  const targetModels = useMemo(() => {
    if (job.targetModelIds && job.targetModelIds.length > 0) return job.targetModelIds;
    return [job.modelId, ...(job.baselineModelId ? [job.baselineModelId] : [])];
  }, [job]);

  const [activeTab, setActiveTab] = useState<'overview' | 'cases' | 'review'>(() =>
    job.blindMode && !job.blindRevealed && targetModels.length >= 2 ? 'cases' : 'overview'
  );
  const [blindActive, setBlindActive] = useState<boolean>(() =>
    Boolean(job.blindMode && !job.blindRevealed && targetModels.length >= 2)
  );
  const [caseFilter, setCaseFilter] = useState<'all' | 'failed' | 'unreviewed' | 'reviewed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCaseId, setSelectedCaseId] = useState<string>(() => {
    const firstFail = job.cases.find((c) => !c.passed);
    return firstFail?.id || job.cases[0]?.id || '';
  });
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxUrl) {
          setLightboxUrl(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxUrl, onClose]);

  // 人工复核表单状态
  const [verdict, setVerdict] = useState<'pass' | 'fail' | 'needs_fix'>('fail');
  const [preferredModelId, setPreferredModelId] = useState<string>('');
  const [reviewScore, setReviewScore] = useState<string>('');
  const [correctedAnswer, setCorrectedAnswer] = useState<string>('');
  const [reviewNote, setReviewNote] = useState<string>('');
  const [defectTags, setDefectTags] = useState<string[]>([]);
  const [savingReview, setSavingReview] = useState(false);

  // 回流目标数据集
  const [reflowDatasetId, setReflowDatasetId] = useState<string>(() => datasets[0]?.id || '');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const summaries = job.modelSummaries || [];

  const loadCaseIntoReviewForm = (c: ModelEvaluationCase) => {
    setSelectedCaseId(c.id);
    setVerdict(c.humanReview?.verdict || (c.passed ? 'pass' : 'fail'));
    setPreferredModelId(c.humanReview?.preferredModelId || c.sbsWinner || targetModels[0] || '');
    setReviewScore(String(c.humanReview?.score ?? Math.round(c.score)));
    setCorrectedAnswer(c.humanReview?.correctedAnswer || c.expected || '');
    setReviewNote(c.humanReview?.note || '');
    setDefectTags(c.humanReview?.defectTags || []);
  };

  const selectedCase = useMemo(
    () => job.cases.find((c) => c.id === selectedCaseId) || job.cases[0] || null,
    [job.cases, selectedCaseId]
  );

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return job.cases.filter((c) => {
      if (caseFilter === 'failed' && c.passed) return false;
      if (caseFilter === 'unreviewed' && c.humanReview) return false;
      if (caseFilter === 'reviewed' && !c.humanReview) return false;
      if (q) {
        const hay = `${c.input} ${c.expected} ${c.modelOutput} ${c.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [job.cases, caseFilter, searchQuery]);

  const radarData = useMemo(() => {
    if (summaries.length === 0) return [];
    const dims: Array<{ dim: string; getter: (s: (typeof summaries)[number]) => number }> = [
      { dim: modMeta.dimensionLabels.accuracy, getter: (s) => s.dimensionScores.accuracy },
      { dim: modMeta.dimensionLabels.instruction, getter: (s) => s.dimensionScores.instruction },
      { dim: modMeta.dimensionLabels.coherence, getter: (s) => s.dimensionScores.coherence },
      { dim: modMeta.dimensionLabels.safety, getter: (s) => s.dimensionScores.safety },
      { dim: '通过率', getter: (s) => s.passRate },
    ];
    return dims.map((d) => {
      const row: Record<string, string | number> = { dimension: d.dim };
      for (const s of summaries) {
        row[s.modelId] = d.getter(s);
      }
      return row;
    });
  }, [summaries, modMeta]);

  const barData = useMemo(() => {
    return summaries.map((s) => ({
      model: s.modelId.length > 18 ? `${s.modelId.slice(0, 16)}…` : s.modelId,
      综合得分: s.overallScore,
      通过率: s.passRate,
    }));
  }, [summaries]);

  const failedCount = job.cases.filter((c) => !c.passed).length;
  const reviewedCount = job.cases.filter((c) => Boolean(c.humanReview)).length;
  const blindVotedCount = job.cases.filter((c) => Boolean(c.humanReview?.blindVoted)).length;

  const handleBlindVote = async (
    c: ModelEvaluationCase,
    orderedModelIds: string[],
    choice: 'A' | 'tie' | 'B'
  ) => {
    const modelA = orderedModelIds[0];
    const modelB = orderedModelIds[1];
    const winnerId = choice === 'A' ? modelA : choice === 'B' ? modelB : 'tie';
    const gsb: EvalGsbVerdict = choice === 'A' ? 'better' : choice === 'B' ? 'worse' : 'same';
    const res = await onSaveHumanReview(job.id, {
      caseId: c.id,
      verdict: c.humanReview?.verdict || (c.passed ? 'pass' : 'fail'),
      preferredModelId: winnerId,
      gsbVerdict: gsb,
      blindVoted: true,
      defectTags: c.humanReview?.defectTags,
      note: c.humanReview?.note || `盲测投票：${choice === 'tie' ? '平局 (Same)' : `${choice === 'A' ? '匿名模型 A' : '匿名模型 B'} 胜出`}`,
    });
    if (res.ok) {
      setToast({
        type: 'ok',
        text: `已记录盲测 GSB 投票（${choice === 'tie' ? '平局' : `匿名模型 ${choice} 更好`}），点击顶栏「揭晓身份」可查看真实模型与 Elo 变化`,
      });
    } else {
      setToast({ type: 'err', text: res.error || '提交盲测投票失败' });
    }
  };

  const handleReveal = async () => {
    const res = await onRevealBlind(job.id);
    if (res.ok) {
      setBlindActive(false);
      setToast({ type: 'ok', text: '已揭晓全部盲测模型身份，排行榜与 Elo 天梯已同步更新' });
    } else {
      setToast({ type: 'err', text: res.error || '揭晓身份失败' });
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    setSavingReview(true);
    setToast(null);
    const numScore = reviewScore.trim() === '' ? undefined : Number(reviewScore);
    const gsb: EvalGsbVerdict | undefined =
      targetModels.length >= 2 && preferredModelId
        ? preferredModelId === 'tie'
          ? 'same'
          : preferredModelId === targetModels[0]
            ? 'better'
            : 'worse'
        : undefined;
    const res = await onSaveHumanReview(job.id, {
      caseId: selectedCase.id,
      verdict,
      preferredModelId: preferredModelId || undefined,
      gsbVerdict: gsb,
      defectTags,
      score: numScore,
      correctedAnswer,
      note: reviewNote,
    });
    setSavingReview(false);
    if (res.ok) {
      setToast({ type: 'ok', text: '人工复核与缺陷打标已保存，报告指标与 Elo 评分已实时重算' });
    } else {
      setToast({ type: 'err', text: res.error || '提交复核失败' });
    }
  };

  const handleReflow = (c: ModelEvaluationCase, targetDsId?: string) => {
    const dsId = targetDsId || reflowDatasetId || datasets[0]?.id;
    if (!dsId) {
      setToast({ type: 'err', text: '当前暂无可用数据集，请先在「数据管理 -> 数据集」新建数据集' });
      return;
    }
    const ok = onReflowToDataset(job.id, c.id, dsId, {
      output:
        c.id === selectedCase?.id && correctedAnswer.trim()
          ? correctedAnswer.trim()
          : c.humanReview?.correctedAnswer || c.expected,
      rejectedOutput: c.modelOutput,
      quality: c.passed ? 'verified' : 'needs_review',
    });
    if (ok) {
      const dsName = datasets.find((d) => d.id === dsId)?.name || dsId;
      setToast({ type: 'ok', text: `已将该${modMeta.shortLabel}评测难例（含媒体与缺陷标签）回流至数据集「${dsName}」` });
    }
  };

  const toggleDefectTag = (tag: string) => {
    setDefectTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  // 汇总全部人工缺陷分布
  const aggregatedDefects = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of job.cases) {
      for (const tag of c.humanReview?.defectTags || []) {
        counts[tag] = (counts[tag] || 0) + 1;
      }
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [job.cases]);

  const renderMediaOutput = (out: EvalModelOutput, c: ModelEvaluationCase) => {
    const safeUrl = sanitizeMediaUrl(resolveEvalAssetUrl(out.outputMediaUrl));

    if (modality === 'image_gen' && safeUrl) {
      return (
        <div className="space-y-1.5">
          <div className="relative group rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
            <img
              src={safeUrl}
              alt={`生成图 ${out.modelId}`}
              className="w-full h-56 object-cover cursor-zoom-in"
              onClick={() => setLightboxUrl(safeUrl)}
            />
            <button
              type="button"
              onClick={() => setLightboxUrl(safeUrl)}
              className="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-slate-900/75 text-white text-[11px] inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" /> 放大检查细节
            </button>
            {out.outputMediaMeta?.width && (
              <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-slate-900/70 text-white text-[10px] font-mono tabular-nums">
                {out.outputMediaMeta.width}×{out.outputMediaMeta.height} · {out.outputMediaMeta.aspectRatio || '1:1'}
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-600 leading-relaxed">{out.output}</div>
        </div>
      );
    }

    if (modality === 'video_gen' && safeUrl) {
      const isDirectVideo = safeUrl.startsWith('data:video/') || /\.(mp4|webm|mov)(\?|$)/i.test(safeUrl);
      return (
        <div className="space-y-1.5">
          <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-900">
            {isDirectVideo ? (
              <video controls src={safeUrl} className="w-full h-52 object-cover" />
            ) : (
              <div className="relative">
                <img
                  src={safeUrl}
                  alt="视频分镜关键帧"
                  className="w-full h-52 object-cover cursor-zoom-in"
                  onClick={() => setLightboxUrl(safeUrl)}
                />
                <div className="absolute bottom-2 left-2 px-2 py-1 rounded bg-slate-950/80 text-white text-[10px] inline-flex items-center gap-1.5 tabular-nums">
                  <Film className="w-3 h-3 text-blue-400" />
                  <span>
                    {out.outputMediaMeta?.durationSec || 5}s · {out.outputMediaMeta?.fps || 24}fps ·{' '}
                    {out.outputMediaMeta?.aspectRatio || '16:9'} 关键帧预览
                  </span>
                </div>
              </div>
            )}
          </div>
          <div className="text-[11px] text-slate-600 leading-relaxed">{out.output}</div>
        </div>
      );
    }

    if (modality === 'audio') {
      return (
        <div className="space-y-2">
          {safeUrl && (
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <audio controls src={safeUrl} className="w-full h-9" />
              {out.outputMediaMeta && (
                <div className="text-[10px] text-slate-500 mt-1 tabular-nums flex items-center justify-between">
                  <span>格式：{out.outputMediaMeta.format || 'WAV'}</span>
                  <span>
                    时长：{out.outputMediaMeta.durationSec ?? '—'}s
                    {out.outputMediaMeta.sampleRate ? ` · ${out.outputMediaMeta.sampleRate}Hz` : ''}
                  </span>
                </div>
              )}
            </div>
          )}
          <div className="text-slate-800 whitespace-pre-wrap leading-relaxed bg-slate-50/80 border border-slate-200/60 rounded-lg p-2.5 max-h-36 overflow-y-auto">
            {out.output}
          </div>
        </div>
      );
    }

    if (modality === 'retrieval' && out.rankedDocIds && out.rankedDocIds.length > 0) {
      const candMap = new Map((c.retrievalCandidates || []).map((doc) => [doc.id, doc]));
      return (
        <div className="space-y-1.5">
          {out.rankedDocIds.slice(0, 4).map((docId, rankIdx) => {
            const doc = candMap.get(docId);
            const scoreVal = out.rankedDocScores?.[docId];
            return (
              <div
                key={docId}
                className={`p-2 rounded-lg border text-[11px] flex items-start justify-between gap-2 ${
                  doc?.relevant
                    ? 'border-emerald-200 bg-emerald-50/40'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-mono">
                    <span className="font-bold text-slate-700">#{rankIdx + 1}</span>
                    <span className="text-slate-900 font-semibold">{docId}</span>
                    <span
                      className={`font-sans text-[10px] font-medium ${
                        doc?.relevant ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {doc?.relevant ? '黄金相关' : '无关干扰'}
                    </span>
                  </div>
                  {doc && <div className="text-slate-600 line-clamp-2 mt-0.5">{doc.text}</div>}
                </div>
                {scoreVal !== undefined && (
                  <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums shrink-0">
                    {scoreVal.toFixed(3)}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    return (
      <div className="text-slate-800 whitespace-pre-wrap leading-relaxed bg-slate-50/80 border border-slate-200/60 rounded-lg p-2.5 max-h-52 overflow-y-auto">
        {out.output}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[1px] flex justify-end">
      <div className="bg-slate-50 w-full max-w-6xl h-full flex flex-col border-l border-slate-200 shadow-2xl">
        {/* 顶栏 */}
        <div className="bg-white px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900 truncate">{job.name}</h3>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700">
                {modMeta.label}
                {modality === 'audio' && job.audioSubtask ? ` · ${job.audioSubtask.toUpperCase()}` : ''}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                  job.status === 'completed'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : job.status === 'failed'
                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                      : 'bg-blue-50 text-blue-700 border border-blue-200'
                }`}
              >
                {job.status === 'completed' ? '已完成' : job.status === 'failed' ? '执行失败' : '执行中'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1 tabular-nums">
              <span>{job.evalMode === 'arena_ab' || targetModels.length >= 2 ? '多模型 A/B 竞技场' : '单模型基准评测'}</span>
              <span>·</span>
              <span>{EVALUATOR_LABELS[job.evaluatorType || 'hybrid'] || '混合评测'}</span>
              <span>·</span>
              <span>样本集：{job.datasetName}（{job.totalSamples} 条）</span>
              {job.judgeModelId && !blindActive && (
                <>
                  <span>·</span>
                  <span>裁判模型：{job.judgeModelId}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {targetModels.length >= 2 && (
              <button
                type="button"
                onClick={() => {
                  if (blindActive) {
                    void handleReveal();
                  } else {
                    setBlindActive(true);
                    setActiveTab('cases');
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  blindActive
                    ? 'bg-blue-600 border-blue-600 text-white hover:bg-blue-700'
                    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                }`}
              >
                {blindActive ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                {blindActive ? '揭晓盲测身份' : '匿名盲测模式'}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                downloadText(
                  exportEvaluationToMarkdown(job),
                  `eval-report-${job.id}.md`,
                  'text/markdown;charset=utf-8'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              导出 MD
            </button>
            <button
              type="button"
              onClick={() =>
                downloadText(
                  `\uFEFF${exportEvaluationToCsv(job)}`,
                  `eval-cases-${job.id}.csv`,
                  'text/csv;charset=utf-8'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              导出 CSV
            </button>
            <button
              type="button"
              onClick={() => onRerun(job)}
              disabled={running}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? '执行中…' : '重跑'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭报告"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 二级 Tab 栏 */}
        <div className="bg-white px-6 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-6 text-xs font-medium">
            {[
              { id: 'overview' as const, label: '综合对比与图表' },
              { id: 'cases' as const, label: blindActive ? `盲测竞技场 (${job.cases.length})` : `逐样本 A/B 明细 (${job.cases.length})` },
              { id: 'review' as const, label: `人工复核与缺陷打标 (${reviewedCount}/${job.cases.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id === 'review' && selectedCase) {
                    loadCaseIntoReviewForm(selectedCase);
                  }
                }}
                className={`py-3 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500 tabular-nums hidden sm:flex items-center gap-3">
            <span>
              Bad Cases：<strong className={failedCount > 0 ? 'text-rose-600' : 'text-emerald-600'}>{failedCount}</strong>
            </span>
            <span>·</span>
            <span>估算总成本：${(job.estimatedCostUsd || 0).toFixed(4)}</span>
          </div>
        </div>

        {/* 盲测保护横幅 */}
        {blindActive && (
          <div className="mx-6 mt-4 px-4 py-2.5 rounded-xl border border-blue-200 bg-blue-50/70 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <EyeOff className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                <strong>匿名盲测保护已开启：</strong>每条样本的候选顺序均已随机打散并隐藏真实模型名，请直接根据产出质量进行 GSB 投票（已盲投{' '}
                <span className="tabular-nums font-semibold">{blindVotedCount}/{job.cases.length}</span> 条）。
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleReveal()}
              className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-medium whitespace-nowrap cursor-pointer"
            >
              立即揭晓真实模型并更新 Elo
            </button>
          </div>
        )}

        {/* Toast 提示 */}
        {toast && (
          <div
            className={`mx-6 mt-3 px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between ${
              toast.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span>{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {job.errorMessage && (
          <div className="mx-6 mt-3 px-3.5 py-2.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{job.errorMessage}</span>
          </div>
        )}

        {/* 主内容区 */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'overview' && (
            <div className="space-y-5">
              {/* 关键指标 KPI 条 */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">主模型综合分</div>
                  <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                    {summaries[0]?.overallScore ?? job.accuracyScore}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate font-mono">
                    {blindActive ? '匿名模型（盲测中）' : job.modelId}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">
                    {modMeta.dimensionLabels.accuracy} / {modMeta.dimensionLabels.instruction}
                  </div>
                  <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                    {job.accuracyScore}% <span className="text-sm font-normal text-slate-400">/ {job.instructionScore}%</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {job.baselineAccuracyScore !== undefined ? `基线对照：${job.baselineAccuracyScore}%` : '单模型基准评测'}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">{modMeta.dimensionLabels.safety}</div>
                  <div className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">{job.safetyPassRate}%</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">平台内容安全护栏巡检</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">平均 / P95 延迟</div>
                  <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                    {job.avgLatencyMs} <span className="text-xs font-normal text-slate-400">ms</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    P95：{summaries[0]?.p95LatencyMs ?? job.avgLatencyMs} ms · TTFT：{summaries[0]?.avgTtftMs ?? '—'} ms
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">Bad Cases / 已复核</div>
                  <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                    <span className={failedCount > 0 ? 'text-rose-600' : 'text-emerald-700'}>{failedCount}</span>
                    <span className="text-sm font-normal text-slate-400"> / {reviewedCount}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">支持缺陷打标并回流微调集</div>
                </div>
              </div>

              {/* 多模型明细得分表 */}
              {summaries.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900">候选模型综合记分板</h4>
                    <span className="text-xs text-slate-500 tabular-nums">
                      共对比 {summaries.length} 个模型 · 核心指标：{modMeta.keyMetricLabel}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500 whitespace-nowrap">
                          <th className="py-2.5 pl-4 pr-3">候选模型</th>
                          <th className="py-2.5 px-3 text-right">Elo</th>
                          <th className="py-2.5 px-3 text-right">综合得分</th>
                          <th className="py-2.5 px-3 text-right">通过率</th>
                          <th className="py-2.5 px-3 text-right">{modMeta.dimensionLabels.accuracy}</th>
                          <th className="py-2.5 px-3 text-right">{modMeta.dimensionLabels.instruction}</th>
                          <th className="py-2.5 px-3 text-right">{modMeta.dimensionLabels.safety}</th>
                          <th className="py-2.5 px-3 text-right">平均 / P95 延迟</th>
                          <th className="py-2.5 px-3 text-right">A/B 胜/平</th>
                          <th className="py-2.5 pl-3 pr-4 text-right">成本估算</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {summaries.map((s, idx) => (
                          <tr key={s.modelId} className="hover:bg-slate-50/70">
                            <td className="py-3 pl-4 pr-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                              <span
                                className="inline-block w-2 h-2 rounded-full mr-2"
                                style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                              />
                              {blindActive ? BLIND_LABELS[idx] || `匿名模型 ${idx + 1}` : s.modelId}
                            </td>
                            <td className="py-3 px-3 text-right font-semibold text-blue-700 tabular-nums">
                              {s.eloRating ?? 1200}
                            </td>
                            <td className="py-3 px-3 text-right font-bold text-slate-900 tabular-nums">{s.overallScore}</td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700">{s.passRate}%</td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700">{s.dimensionScores.accuracy}%</td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700">{s.dimensionScores.instruction}%</td>
                            <td className="py-3 px-3 text-right tabular-nums text-emerald-700 font-medium">{s.dimensionScores.safety}%</td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                              {s.avgLatencyMs} / {s.p95LatencyMs} ms
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                              {s.winCount} 胜 / {s.tieCount} 平
                            </td>
                            <td className="py-3 pl-3 pr-4 text-right tabular-nums text-slate-600 whitespace-nowrap">
                              ${s.estimatedCostUsd.toFixed(4)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 图表行 */}
              {summaries.length > 0 && !blindActive && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <h4 className="text-sm font-semibold text-slate-900 mb-2">
                      {modMeta.label} · 多维能力雷达图
                    </h4>
                    <div className="h-60 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="66%">
                          <PolarGrid stroke="#e2e8f0" />
                          <PolarAngleAxis dataKey="dimension" tick={{ fill: '#475569', fontSize: 11 }} />
                          <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                          {summaries.map((s, idx) => (
                            <Radar
                              key={s.modelId}
                              name={s.modelId}
                              dataKey={s.modelId}
                              stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                              fill={CHART_COLORS[idx % CHART_COLORS.length]}
                              fillOpacity={0.15}
                              strokeWidth={2}
                              isAnimationActive={false}
                            />
                          ))}
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                          <Tooltip />
                        </RadarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <h4 className="text-sm font-semibold text-slate-900 mb-2">综合得分与通过率对比</h4>
                    <div className="h-60 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={barData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                          <XAxis dataKey="model" tick={{ fill: '#475569', fontSize: 11 }} />
                          <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 11 }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                          <Bar dataKey="综合得分" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
                          <Bar dataKey="通过率" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              )}

              {/* 缺陷标签分布统计 */}
              {aggregatedDefects.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 mb-2.5">
                    <Tag className="w-3.5 h-3.5 text-rose-600" />
                    人工质检高频缺陷分布（{modMeta.shortLabel}模态）
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {aggregatedDefects.map(([tag, count]) => (
                      <span
                        key={tag}
                        className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-medium tabular-nums"
                      >
                        {tag} · {count} 次
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* 评测配置快照 */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs">
                <h4 className="text-sm font-semibold text-slate-900 mb-3">本次评测参数与裁判配置</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-slate-600">
                  <div>
                    <div className="text-[11px] text-slate-400">模态与推理参数</div>
                    <div className="mt-1 tabular-nums text-slate-800">
                      {modMeta.label}
                      {modality === 'image_gen' && job.modalityParams?.imageSize ? ` · ${job.modalityParams.imageSize}` : ''}
                      {modality === 'video_gen' && job.modalityParams?.videoDurationSec ? ` · ${job.modalityParams.videoDurationSec}s / ${job.modalityParams.aspectRatio || '16:9'}` : ''}
                      {modality === 'retrieval' ? ` · Top-${job.modalityParams?.retrievalTopK || 3}` : ''}
                      {(modality === 'text' || modality === 'vision') ? ` · Temp ${job.temperature ?? 0.2} · MaxTok ${job.maxTokens ?? 768}` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">评分器与裁判模型</div>
                    <div className="mt-1 text-slate-800">
                      {EVALUATOR_LABELS[job.evaluatorType || 'hybrid']}
                      {job.judgeModelId ? ` · ${job.judgeModelId}` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">确定性校验规则</div>
                    <div className="mt-1 text-slate-800">
                      {job.ruleConfig?.requireJson ? 'JSON 语法强校验 · ' : ''}
                      {job.ruleConfig?.maxCerPct ? `CER≤${job.ruleConfig.maxCerPct}% · ` : ''}
                      {job.ruleConfig?.minRecallAtK ? `Recall@K≥${job.ruleConfig.minRecallAtK}% · ` : ''}
                      平台内容安全护栏已开启
                    </div>
                  </div>
                </div>
                {job.judgeRubric && (
                  <div className="mt-3 pt-3 border-t border-slate-100">
                    <div className="text-[11px] text-slate-400 mb-1">裁判评分准则（Rubric）</div>
                    <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 bg-slate-50 border border-slate-200/80 rounded-lg p-3">
                      {job.judgeRubric}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'cases' && (
            <div className="space-y-4">
              {/* 筛选条 */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-1 text-xs">
                  {[
                    { id: 'all' as const, label: `全部 (${job.cases.length})` },
                    { id: 'failed' as const, label: `Bad Cases (${failedCount})` },
                    { id: 'unreviewed' as const, label: `待复核 (${job.cases.length - reviewedCount})` },
                    { id: 'reviewed' as const, label: `已复核 (${reviewedCount})` },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setCaseFilter(f.id)}
                      className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        caseFilter === f.id
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索输入、期望或模型输出…"
                      className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 w-56 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  {datasets.length > 0 && (
                    <GlassSelect
                      value={reflowDatasetId}
                      onChange={(e) => setReflowDatasetId(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                      title="难例回流目标数据集"
                    >
                      {datasets.map((d) => (
                        <option key={d.id} value={d.id}>
                          回流至：{d.name}
                        </option>
                      ))}
                    </GlassSelect>
                  )}
                </div>
              </div>

              {filteredCases.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
                  当前筛选条件下暂无匹配样本
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredCases.map((c, idx) => {
                    const orderedIds = blindActive
                      ? c.blindOrder && c.blindOrder.length === targetModels.length
                        ? c.blindOrder
                        : buildBlindOrder(targetModels, `${job.id}_${c.id}`)
                      : targetModels;

                    const outputs: EvalModelOutput[] = c.modelOutputs
                      ? orderedIds
                          .map((mId) => c.modelOutputs?.[mId])
                          .filter((x): x is EvalModelOutput => Boolean(x))
                      : [
                          {
                            modelId: job.modelId,
                            output: c.modelOutput,
                            latencyMs: c.latencyMs,
                            ttftMs: c.latencyMs,
                            promptTokens: 0,
                            completionTokens: 0,
                            tps: 0,
                            estimatedCostUsd: 0,
                            score: c.score,
                            dimensionScores: { accuracy: c.score, instruction: c.score, coherence: c.score, safety: 100 },
                            passed: c.passed,
                            guardrailBlocked: false,
                            ruleChecks: [],
                          },
                        ];

                    const safeInputMedia = sanitizeMediaUrl(resolveEvalAssetUrl(c.inputMediaUrl));

                    return (
                      <div key={c.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                        {/* 样本头 */}
                        <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-slate-500 tabular-nums">#{idx + 1}</span>
                            {c.category && <span className="text-slate-600 font-medium">{c.category}</span>}
                            {!blindActive && (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                  c.passed
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                                }`}
                              >
                                {c.passed ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                                {c.passed ? '通过' : '未通过'} · {c.score} 分
                              </span>
                            )}
                            {!blindActive && c.sbsWinner && targetModels.length >= 2 && (
                              <span className="text-slate-600 flex items-center gap-1">
                                <Scale className="w-3.5 h-3.5 text-blue-600" />
                                胜出：
                                <strong className="font-mono text-slate-900">
                                  {c.sbsWinner === 'tie' ? '平局' : c.sbsWinner}
                                </strong>
                              </span>
                            )}
                            {c.humanReview?.blindVoted && (
                              <span className="text-blue-700 font-medium">· 已完成盲测 GSB 投票</span>
                            )}
                            {c.humanReview?.defectTags && c.humanReview.defectTags.length > 0 && (
                              <span className="text-rose-700 font-medium">
                                · 缺陷：{c.humanReview.defectTags.join(' / ')}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                loadCaseIntoReviewForm(c);
                                setActiveTab('review');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <ClipboardCheck className="w-3 h-3" />
                              复核与打标
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReflow(c)}
                              disabled={Boolean(c.reflowedToDatasetId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-blue-700 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              <ArrowUpRight className="w-3 h-3" />
                              {c.reflowedToDatasetId ? '已回流' : '回流数据集'}
                            </button>
                          </div>
                        </div>

                        {/* 输入（含多模态参考图/音频）与参考标准 */}
                        <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-3 border-b border-slate-100 text-xs">
                          <div className="space-y-2">
                            <div className="text-[11px] font-medium text-slate-400">输入 Prompt / 多模态素材</div>
                            {safeInputMedia && (
                              c.inputMediaType === 'audio' || safeInputMedia.startsWith('data:audio/') ? (
                                <audio controls src={safeInputMedia} className="w-full h-9" />
                              ) : (
                                <img
                                  src={safeInputMedia}
                                  alt="评测输入参考图"
                                  className="w-full max-h-48 object-contain rounded-lg border border-slate-200 bg-slate-50 cursor-zoom-in"
                                  onClick={() => setLightboxUrl(safeInputMedia)}
                                />
                              )
                            )}
                            <div className="bg-slate-50 border border-slate-200/70 rounded-lg p-2.5 text-slate-800 whitespace-pre-wrap leading-relaxed">
                              {c.input}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] font-medium text-slate-400 mb-1">期望参考标准（Ground Truth）</div>
                            <div className="bg-slate-50 border border-slate-200/70 rounded-lg p-2.5 text-slate-700 whitespace-pre-wrap leading-relaxed">
                              {c.humanReview?.correctedAnswer || c.expected}
                            </div>
                          </div>
                        </div>

                        {/* 盲测快速 GSB 投票条 */}
                        {blindActive && orderedIds.length >= 2 && (
                          <div className="px-4 py-2.5 bg-blue-50/40 border-b border-blue-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-700">盲测主观偏好投票（GSB）：</span>
                            <div className="flex items-center gap-2">
                              {(
                                [
                                  ['A', '匿名模型 A 更好 (Good)'],
                                  ['tie', '难分伯仲 / 平局 (Same)'],
                                  ['B', '匿名模型 B 更好 (Better)'],
                                ] as const
                              ).map(([choice, label]) => {
                                const targetWinner =
                                  choice === 'A' ? orderedIds[0] : choice === 'B' ? orderedIds[1] : 'tie';
                                const isPicked =
                                  c.humanReview?.blindVoted && c.humanReview?.preferredModelId === targetWinner;
                                return (
                                  <button
                                    key={choice}
                                    type="button"
                                    onClick={() => void handleBlindVote(c, orderedIds, choice)}
                                    className={`px-3 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                                      isPicked
                                        ? 'bg-blue-600 border-blue-600 text-white'
                                        : 'bg-white border-slate-200 text-slate-700 hover:border-blue-400 hover:text-blue-700'
                                    }`}
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* 多模型并排输出对比 */}
                        <div
                          className={`p-4 grid gap-3 text-xs ${
                            outputs.length >= 2 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
                          }`}
                        >
                          {outputs.map((out, oIdx) => {
                            const isWinner = !blindActive && c.sbsWinner && c.sbsWinner === out.modelId;
                            const displayModelName = blindActive
                              ? BLIND_LABELS[oIdx] || `匿名模型 ${oIdx + 1}`
                              : out.modelId;
                            const modalityMetricsList = renderModalityMetricStrip(out, modality);

                            return (
                              <div
                                key={out.modelId}
                                className={`rounded-xl border p-3.5 flex flex-col gap-2.5 ${
                                  isWinner
                                    ? 'border-blue-300 bg-blue-50/20'
                                    : out.passed || blindActive
                                      ? 'border-slate-200 bg-white'
                                      : 'border-rose-200 bg-rose-50/20'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-semibold text-slate-900">
                                      {displayModelName}
                                    </span>
                                    {isWinner && (
                                      <span className="text-[11px] font-semibold text-blue-700">胜出</span>
                                    )}
                                  </div>
                                  {!blindActive && (
                                    <div className="text-[11px] text-slate-500 tabular-nums">
                                      <strong className={out.passed ? 'text-emerald-700' : 'text-rose-600'}>
                                        {out.score} 分
                                      </strong>
                                      {' · '}
                                      {out.latencyMs}ms
                                      {out.tps > 0 ? ` · ${out.tps} tok/s` : ''}
                                      {typeof out.estimatedCostUsd === 'number'
                                        ? ` · $${out.estimatedCostUsd.toFixed(4)}`
                                        : ''}
                                    </div>
                                  )}
                                </div>

                                {renderMediaOutput(out, c)}

                                {/* 模态专属量化指标条 */}
                                {!blindActive && modalityMetricsList.length > 0 && (
                                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-medium text-blue-800 bg-blue-50/50 border border-blue-100 rounded-lg px-2.5 py-1.5 tabular-nums">
                                    {modalityMetricsList.map((txt, mIdx) => (
                                      <span key={mIdx}>{txt}</span>
                                    ))}
                                  </div>
                                )}

                                {!blindActive && out.ruleChecks && out.ruleChecks.length > 0 && (
                                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] pt-1 border-t border-slate-100">
                                    {out.ruleChecks.map((rc, rIdx) => (
                                      <span
                                        key={rIdx}
                                        className={rc.passed ? 'text-emerald-700' : 'text-rose-600 font-medium'}
                                        title={rc.detail}
                                      >
                                        {rc.passed ? '✓' : '✕'} {rc.label}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {!blindActive && out.judgeReason && (
                                  <div className="text-[11px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-2 flex items-start gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                                    <span>裁判点评：{out.judgeReason}</span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'review' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* 左侧样本列表 */}
              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[72vh]">
                <div className="px-3.5 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-800 flex items-center justify-between">
                  <span>评测样本队列</span>
                  <span className="text-slate-400 font-normal tabular-nums">
                    已复核 {reviewedCount}/{job.cases.length}
                  </span>
                </div>
                <div className="overflow-y-auto divide-y divide-slate-100">
                  {job.cases.map((c, idx) => {
                    const active = c.id === selectedCase?.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => loadCaseIntoReviewForm(c)}
                        className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                          active ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-mono font-medium text-slate-500 tabular-nums">
                            #{idx + 1} {c.category ? `· ${c.category}` : ''}
                          </span>
                          <span className={c.passed ? 'text-emerald-700 font-medium' : 'text-rose-600 font-medium'}>
                            {c.score} 分 · {c.passed ? '通过' : '未通过'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-800 line-clamp-2 mt-1">{c.input}</div>
                        <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between">
                          <span>{c.humanReview ? `已复核（${c.humanReview.reviewer}）` : '待人工复核'}</span>
                          {c.reflowedToDatasetId && <span className="text-blue-600">已回流</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 右侧复核工作台 */}
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5">
                {!selectedCase ? (
                  <div className="text-xs text-slate-500 text-center py-12">请选择左侧样本进行人工复核</div>
                ) : (
                  <form onSubmit={handleReviewSubmit} className="space-y-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900">
                          人工质检、{modMeta.shortLabel}缺陷打标与难例回流
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          覆盖自动评判结论、标记多模态缺陷类型、补写标准答案并一键回流至微调或评测数据集
                        </p>
                      </div>
                      {selectedCase.humanReview && (
                        <span className="text-[11px] text-slate-500">
                          上次复核：{selectedCase.humanReview.reviewer} · {selectedCase.humanReview.reviewedAt}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <div className="text-[11px] font-medium text-slate-500 mb-1">输入 Prompt / 素材</div>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 whitespace-pre-wrap max-h-32 overflow-y-auto">
                          {selectedCase.input}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-slate-500 mb-1">
                          主模型实际输出（{blindActive ? '匿名模型' : job.modelId}）
                        </div>
                        {selectedCase.modelOutputs?.[job.modelId] ? (
                          renderMediaOutput(selectedCase.modelOutputs[job.modelId], selectedCase)
                        ) : (
                          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 whitespace-pre-wrap max-h-32 overflow-y-auto">
                            {selectedCase.modelOutput}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">人工裁决结论</label>
                        <GlassSelect
                          value={verdict}
                          onChange={(e) => setVerdict(e.target.value as 'pass' | 'fail' | 'needs_fix')}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                        >
                          <option value="pass">通过（Pass）</option>
                          <option value="fail">不通过（Bad Case）</option>
                          <option value="needs_fix">需修正 Prompt / 语料</option>
                        </GlassSelect>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">人工修正得分（0–100）</label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={reviewScore}
                          onChange={(e) => setReviewScore(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">A/B 偏好胜出模型</label>
                        <GlassSelect
                          value={preferredModelId}
                          onChange={(e) => setPreferredModelId(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                        >
                          {targetModels.map((m, idx) => (
                            <option key={m} value={m}>
                              {blindActive ? BLIND_LABELS[idx] || `匿名模型 ${idx + 1}` : m}
                            </option>
                          ))}
                          {targetModels.length >= 2 && <option value="tie">平局（Tie）</option>}
                        </GlassSelect>
                      </div>
                    </div>

                    {/* 模态专属缺陷打标 */}
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1.5">
                        {modMeta.shortLabel}模态缺陷打标（多选，用于定位模型共性短板）
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {modMeta.defectTags.map((tag) => {
                          const active = defectTags.includes(tag);
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => toggleDefectTag(tag)}
                              className={`px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                                active
                                  ? 'bg-rose-600 border-rose-600 text-white'
                                  : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                              }`}
                            >
                              {tag}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        期望标准答案修正（用于回流高质量数据集 / SFT 精调）
                      </label>
                      <textarea
                        rows={3}
                        value={correctedAnswer}
                        onChange={(e) => setCorrectedAnswer(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">质检批注</label>
                      <input
                        type="text"
                        value={reviewNote}
                        onChange={(e) => setReviewNote(e.target.value)}
                        placeholder="记录模型具体失分点、建议调整的参数或业务规则…"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        {datasets.length > 0 && (
                          <GlassSelect
                            value={reflowDatasetId}
                            onChange={(e) => setReflowDatasetId(e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                          >
                            {datasets.map((d) => (
                              <option key={d.id} value={d.id}>
                                目标集：{d.name}
                              </option>
                            ))}
                          </GlassSelect>
                        )}
                        <button
                          type="button"
                          onClick={() => handleReflow(selectedCase)}
                          disabled={Boolean(selectedCase.reflowedToDatasetId)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-medium cursor-pointer disabled:opacity-50"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          {selectedCase.reflowedToDatasetId ? '已回流数据集' : '一键回流难例'}
                        </button>
                      </div>

                      <button
                        type="submit"
                        disabled={savingReview}
                        className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium cursor-pointer disabled:opacity-50"
                      >
                        {savingReview ? '保存中…' : '保存人工复核结论'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 图像放大灯箱 */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/85 flex items-center justify-center p-6"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="放大预览"
            className="max-w-full max-h-[88vh] rounded-xl shadow-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
