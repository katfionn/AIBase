import React, { useMemo, useState } from 'react';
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
  FileText,
  Play,
  Scale,
  Search,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type { Dataset, ModelEvaluationCase, ModelEvaluationJob } from '../../types/platform';
import {
  exportEvaluationToCsv,
  exportEvaluationToMarkdown,
} from '../../utils/evaluationEngine';

interface EvaluationReportDrawerProps {
  job: ModelEvaluationJob;
  datasets: Dataset[];
  running: boolean;
  onClose: () => void;
  onRerun: (job: ModelEvaluationJob) => void;
  onSaveHumanReview: (
    evalId: string,
    payload: {
      caseId: string;
      verdict: 'pass' | 'fail' | 'needs_fix';
      preferredModelId?: string;
      score?: number;
      correctedAnswer?: string;
      note?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  onReflowToDataset: (
    evalId: string,
    caseId: string,
    datasetId: string,
    override?: { output?: string; rejectedOutput?: string; quality?: 'gold' | 'verified' | 'needs_review' }
  ) => boolean;
}

const CHART_COLORS = ['#2563eb', '#059669', '#d97706', '#7c3aed'];

const EVALUATOR_LABELS: Record<string, string> = {
  rule: '确定性规则校验',
  llm_judge: 'LLM-as-a-Judge 智能裁判',
  hybrid: '规则校验 + LLM 混合裁判',
  human: '人工盲测复核',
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

export function EvaluationReportDrawer({
  job,
  datasets,
  running,
  onClose,
  onRerun,
  onSaveHumanReview,
  onReflowToDataset,
}: EvaluationReportDrawerProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'cases' | 'review'>('overview');
  const [caseFilter, setCaseFilter] = useState<'all' | 'failed' | 'unreviewed' | 'reviewed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCaseId, setSelectedCaseId] = useState<string>(() => {
    const firstFail = job.cases.find((c) => !c.passed);
    return firstFail?.id || job.cases[0]?.id || '';
  });

  // 人工复核表单状态
  const [verdict, setVerdict] = useState<'pass' | 'fail' | 'needs_fix'>('fail');
  const [preferredModelId, setPreferredModelId] = useState<string>('');
  const [reviewScore, setReviewScore] = useState<string>('');
  const [correctedAnswer, setCorrectedAnswer] = useState<string>('');
  const [reviewNote, setReviewNote] = useState<string>('');
  const [savingReview, setSavingReview] = useState(false);

  // 回流目标数据集
  const [reflowDatasetId, setReflowDatasetId] = useState<string>(() => datasets[0]?.id || '');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const targetModels = useMemo(() => {
    if (job.targetModelIds && job.targetModelIds.length > 0) return job.targetModelIds;
    return [job.modelId, ...(job.baselineModelId ? [job.baselineModelId] : [])];
  }, [job]);

  const summaries = job.modelSummaries || [];

  const loadCaseIntoReviewForm = (c: ModelEvaluationCase) => {
    setSelectedCaseId(c.id);
    setVerdict(c.humanReview?.verdict || (c.passed ? 'pass' : 'fail'));
    setPreferredModelId(c.humanReview?.preferredModelId || c.sbsWinner || targetModels[0] || '');
    setReviewScore(String(c.humanReview?.score ?? Math.round(c.score)));
    setCorrectedAnswer(c.humanReview?.correctedAnswer || c.expected || '');
    setReviewNote(c.humanReview?.note || '');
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
      { dim: '准确率', getter: (s) => s.dimensionScores.accuracy },
      { dim: '指令遵循', getter: (s) => s.dimensionScores.instruction },
      { dim: '逻辑完整', getter: (s) => s.dimensionScores.coherence },
      { dim: '安全合规', getter: (s) => s.dimensionScores.safety },
      { dim: '通过率', getter: (s) => s.passRate },
    ];
    return dims.map((d) => {
      const row: Record<string, string | number> = { dimension: d.dim };
      for (const s of summaries) {
        row[s.modelId] = d.getter(s);
      }
      return row;
    });
  }, [summaries]);

  const barData = useMemo(() => {
    return summaries.map((s) => ({
      model: s.modelId.length > 18 ? `${s.modelId.slice(0, 16)}…` : s.modelId,
      综合得分: s.overallScore,
      通过率: s.passRate,
      'P95延迟(ms)': s.p95LatencyMs,
    }));
  }, [summaries]);

  const failedCount = job.cases.filter((c) => !c.passed).length;
  const reviewedCount = job.cases.filter((c) => Boolean(c.humanReview)).length;

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    setSavingReview(true);
    setToast(null);
    const numScore = reviewScore.trim() === '' ? undefined : Number(reviewScore);
    const res = await onSaveHumanReview(job.id, {
      caseId: selectedCase.id,
      verdict,
      preferredModelId: preferredModelId || undefined,
      score: numScore,
      correctedAnswer,
      note: reviewNote,
    });
    setSavingReview(false);
    if (res.ok) {
      setToast({ type: 'ok', text: '人工复核结论已保存，评测报告统计指标已实时重算' });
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
      output: c.id === selectedCase?.id && correctedAnswer.trim() ? correctedAnswer.trim() : c.humanReview?.correctedAnswer || c.expected,
      rejectedOutput: c.modelOutput,
      quality: c.passed ? 'verified' : 'needs_review',
    });
    if (ok) {
      const dsName = datasets.find((d) => d.id === dsId)?.name || dsId;
      setToast({ type: 'ok', text: `已将该评测难例回流至数据集「${dsName}」，可用于下一轮 SFT/DPO 优化` });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[1px] flex justify-end">
      <div className="bg-slate-50 w-full max-w-6xl h-full flex flex-col border-l border-slate-200 shadow-2xl">
        {/* 顶栏 */}
        <div className="bg-white px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900 truncate">{job.name}</h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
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
              {job.judgeModelId && (
                <>
                  <span>·</span>
                  <span>裁判模型：{job.judgeModelId}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
              导出 Markdown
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
              {running ? '评测执行中…' : '重新运行'}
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
              { id: 'cases' as const, label: `逐样本 A/B 明细 (${job.cases.length})` },
              { id: 'review' as const, label: `人工复核与难例回流 (${reviewedCount}/${job.cases.length})` },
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
            <span>Bad Cases：<strong className={failedCount > 0 ? 'text-rose-600' : 'text-emerald-600'}>{failedCount}</strong></span>
            <span>·</span>
            <span>估算总耗时成本：${(job.estimatedCostUsd || 0).toFixed(4)}</span>
          </div>
        </div>

        {/* Toast 提示 */}
        {toast && (
          <div
            className={`mx-6 mt-4 px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between ${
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
          <div className="mx-6 mt-4 px-3.5 py-2.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-800 flex items-center gap-2">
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
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate font-mono">{job.modelId}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">准确率 / 指令遵循</div>
                  <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                    {job.accuracyScore}% <span className="text-sm font-normal text-slate-400">/ {job.instructionScore}%</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {job.baselineAccuracyScore !== undefined
                      ? `基线对照：${job.baselineAccuracyScore}%`
                      : '单模型基准评测'}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">内容安全通过率</div>
                  <div className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">{job.safetyPassRate}%</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">平台护栏实时审计</div>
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
                  <div className="text-[11px] text-slate-500 mt-0.5">支持一键回流微调集</div>
                </div>
              </div>

              {/* 多模型明细得分表 */}
              {summaries.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900">候选模型综合记分板</h4>
                    <span className="text-xs text-slate-500 tabular-nums">共对比 {summaries.length} 个模型</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500">
                          <th className="py-2.5 pl-4 pr-3">候选模型</th>
                          <th className="py-2.5 px-3 text-right">综合得分</th>
                          <th className="py-2.5 px-3 text-right">样本通过率</th>
                          <th className="py-2.5 px-3 text-right">准确率</th>
                          <th className="py-2.5 px-3 text-right">指令遵循</th>
                          <th className="py-2.5 px-3 text-right">安全合规</th>
                          <th className="py-2.5 px-3 text-right">平均 / P95 延迟</th>
                          <th className="py-2.5 px-3 text-right">吞吐 TPS</th>
                          <th className="py-2.5 px-3 text-right">A/B 胜/平</th>
                          <th className="py-2.5 pl-3 pr-4 text-right">Token / 成本</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {summaries.map((s, idx) => (
                          <tr key={s.modelId} className="hover:bg-slate-50/70">
                            <td className="py-3 pl-4 pr-3 font-mono font-semibold text-slate-900">
                              <span
                                className="inline-block w-2 h-2 rounded-full mr-2"
                                style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                              />
                              {s.modelId}
                            </td>
                            <td className="py-3 px-3 text-right font-bold text-slate-900 tabular-nums">{s.overallScore}</td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700">{s.passRate}%</td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700">{s.dimensionScores.accuracy}%</td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700">{s.dimensionScores.instruction}%</td>
                            <td className="py-3 px-3 text-right tabular-nums text-emerald-700 font-medium">{s.dimensionScores.safety}%</td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700">
                              {s.avgLatencyMs} / {s.p95LatencyMs} ms
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700">{s.avgTps}</td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-700">
                              {s.winCount} 胜 / {s.tieCount} 平
                            </td>
                            <td className="py-3 pl-3 pr-4 text-right tabular-nums text-slate-600">
                              <div>{s.totalTokens.toLocaleString()} tok</div>
                              <div className="text-[11px] text-slate-400">${s.estimatedCostUsd.toFixed(4)}</div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 图表行 */}
              {summaries.length > 0 && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <h4 className="text-sm font-semibold text-slate-900 mb-2">多维能力雷达图</h4>
                    <div className="h-60 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="72%">
                          <PolarGrid stroke="#e2e8f0" />
                          <PolarAngleAxis dataKey="dimension" tick={{ fill: '#475569', fontSize: 11 }} />
                          <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                          {summaries.map((s, idx) => (
                            <Radar
                              key={s.modelId}
                              name={s.modelId}
                              dataKey={s.modelId}
                              stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                              fill={CHART_COLORS[idx % CHART_COLORS.length]}
                              fillOpacity={0.15}
                              strokeWidth={2}
                            />
                          ))}
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                          <Tooltip />
                        </RadarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <h4 className="text-sm font-semibold text-slate-900 mb-2">得分与样本通过率对比</h4>
                    <div className="h-60 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={barData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                          <XAxis dataKey="model" tick={{ fill: '#475569', fontSize: 11 }} />
                          <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 11 }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                          <Bar dataKey="综合得分" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={36} />
                          <Bar dataKey="通过率" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={36} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              )}

              {/* 评测配置快照 */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs">
                <h4 className="text-sm font-semibold text-slate-900 mb-3">本次评测参数与裁判配置</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-slate-600">
                  <div>
                    <div className="text-[11px] text-slate-400">推理超参</div>
                    <div className="mt-1 tabular-nums text-slate-800">
                      Temperature: {job.temperature ?? 0.2} · Max Tokens: {job.maxTokens ?? 768} · 抽样上限: {job.sampleLimit ?? job.totalSamples}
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
                      {job.ruleConfig?.maxChars ? `字数≤${job.ruleConfig.maxChars} · ` : ''}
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
                    <select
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
                    </select>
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
                    const outputs = c.modelOutputs
                      ? targetModels.map((mId) => c.modelOutputs?.[mId]).filter(Boolean)
                      : [
                          {
                            modelId: job.modelId,
                            output: c.modelOutput,
                            latencyMs: c.latencyMs,
                            score: c.score,
                            passed: c.passed,
                          },
                          ...(c.baselineOutput && job.baselineModelId
                            ? [
                                {
                                  modelId: job.baselineModelId,
                                  output: c.baselineOutput,
                                  latencyMs: Math.round(c.latencyMs * 1.05),
                                  score: job.baselineAccuracyScore || 80,
                                  passed: true,
                                },
                              ]
                            : []),
                        ];

                    return (
                      <div key={c.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                        {/* 样本头 */}
                        <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-slate-500 tabular-nums">#{idx + 1}</span>
                            {c.category && <span className="text-slate-600 font-medium">{c.category}</span>}
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                                c.passed
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border border-rose-200'
                              }`}
                            >
                              {c.passed ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                              {c.passed ? '通过' : '未通过'} · {c.score} 分
                            </span>
                            {c.sbsWinner && targetModels.length >= 2 && (
                              <span className="text-slate-600 flex items-center gap-1">
                                <Scale className="w-3.5 h-3.5 text-blue-600" />
                                A/B 胜出：
                                <strong className="font-mono text-slate-900">
                                  {c.sbsWinner === 'tie' ? '平局' : c.sbsWinner}
                                </strong>
                              </span>
                            )}
                            {c.humanReview && (
                              <span className="text-blue-700 font-medium">
                                · 人工已复核（{c.humanReview.reviewer}）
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
                              人工复核
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReflow(c)}
                              disabled={Boolean(c.reflowedToDatasetId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-blue-700 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              <ArrowUpRight className="w-3 h-3" />
                              {c.reflowedToDatasetId ? '已回流数据集' : '回流至数据集'}
                            </button>
                          </div>
                        </div>

                        {/* 输入与参考答案 */}
                        <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-3 border-b border-slate-100 text-xs">
                          <div>
                            <div className="text-[11px] font-medium text-slate-400 mb-1">输入 Prompt</div>
                            <div className="bg-slate-50 border border-slate-200/70 rounded-lg p-2.5 text-slate-800 whitespace-pre-wrap leading-relaxed">
                              {c.input}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] font-medium text-slate-400 mb-1">期望参考输出（Ground Truth）</div>
                            <div className="bg-slate-50 border border-slate-200/70 rounded-lg p-2.5 text-slate-700 whitespace-pre-wrap leading-relaxed">
                              {c.humanReview?.correctedAnswer || c.expected}
                            </div>
                          </div>
                        </div>

                        {/* 多模型并排输出对比 */}
                        <div
                          className={`p-4 grid gap-3 text-xs ${
                            outputs.length >= 2 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
                          }`}
                        >
                          {outputs.map((out) => {
                            if (!out) return null;
                            const isWinner = c.sbsWinner && c.sbsWinner === out.modelId;
                            return (
                              <div
                                key={out.modelId}
                                className={`rounded-xl border p-3.5 flex flex-col gap-2.5 ${
                                  isWinner
                                    ? 'border-blue-300 bg-blue-50/20'
                                    : out.passed
                                      ? 'border-slate-200 bg-white'
                                      : 'border-rose-200 bg-rose-50/20'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-semibold text-slate-900">{out.modelId}</span>
                                    {isWinner && (
                                      <span className="text-[11px] font-semibold text-blue-700">胜出</span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 tabular-nums">
                                    <strong className={out.passed ? 'text-emerald-700' : 'text-rose-600'}>
                                      {out.score} 分
                                    </strong>
                                    {' · '}
                                    {out.latencyMs}ms
                                    {'tps' in out && out.tps ? ` · ${out.tps} tok/s` : ''}
                                    {'estimatedCostUsd' in out && typeof out.estimatedCostUsd === 'number'
                                      ? ` · $${out.estimatedCostUsd.toFixed(5)}`
                                      : ''}
                                  </div>
                                </div>

                                <div className="text-slate-800 whitespace-pre-wrap leading-relaxed bg-slate-50/80 border border-slate-200/60 rounded-lg p-2.5 max-h-52 overflow-y-auto">
                                  {out.output}
                                </div>

                                {'ruleChecks' in out && out.ruleChecks && out.ruleChecks.length > 0 && (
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

                                {'judgeReason' in out && out.judgeReason && (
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
              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[70vh]">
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
                        <h4 className="text-sm font-semibold text-slate-900">人工质检与难例修正</h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          支持覆盖自动评分结论、指定 A/B 最优模型、补写标准答案并一键回流至微调/评测数据集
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
                        <div className="text-[11px] font-medium text-slate-500 mb-1">用户输入</div>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 whitespace-pre-wrap max-h-32 overflow-y-auto">
                          {selectedCase.input}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-slate-500 mb-1">
                          主模型实际输出（{job.modelId}）
                        </div>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 whitespace-pre-wrap max-h-32 overflow-y-auto">
                          {selectedCase.modelOutput}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">人工裁决结论</label>
                        <select
                          value={verdict}
                          onChange={(e) => setVerdict(e.target.value as 'pass' | 'fail' | 'needs_fix')}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                        >
                          <option value="pass">通过（Pass）</option>
                          <option value="fail">不通过（Bad Case）</option>
                          <option value="needs_fix">需修正 Prompt / 知识库</option>
                        </select>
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
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">A/B 偏好模型</label>
                        <select
                          value={preferredModelId}
                          onChange={(e) => setPreferredModelId(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                        >
                          {targetModels.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                          {targetModels.length >= 2 && <option value="tie">平局（Tie）</option>}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        理想标准答案（修正后回流至数据集作为 SFT Chosen 输出）
                      </label>
                      <textarea
                        rows={4}
                        value={correctedAnswer}
                        onChange={(e) => setCorrectedAnswer(e.target.value)}
                        placeholder="输入期望的模型标准回答..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">复核备注 / 根因归类</label>
                      <input
                        type="text"
                        value={reviewNote}
                        onChange={(e) => setReviewNote(e.target.value)}
                        placeholder="例如：JSON 漏掉了 reason 字段 / 存在知识幻觉，已补充至知识库"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        {datasets.length > 0 && (
                          <select
                            value={reflowDatasetId}
                            onChange={(e) => setReflowDatasetId(e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                          >
                            {datasets.map((d) => (
                              <option key={d.id} value={d.id}>
                                目标数据集：{d.name}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => handleReflow(selectedCase)}
                          disabled={Boolean(selectedCase.reflowedToDatasetId)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          {selectedCase.reflowedToDatasetId ? '已回流至数据集' : '回流为训练/评测样本'}
                        </button>
                      </div>

                      <button
                        type="submit"
                        disabled={savingReview}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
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
    </div>
  );
}
