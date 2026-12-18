import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  GitCompare,
  Minus,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { ModelEvaluationJob } from '../../types/platform';
import {
  compareEvaluationRuns,
  MODALITY_META,
  resolveEvalAssetUrl,
  sanitizeMediaUrl,
} from '../../utils/multimodalEvaluation';

interface EvaluationDiffDrawerProps {
  baseJob: ModelEvaluationJob;
  candidateJob: ModelEvaluationJob;
  onClose: () => void;
}

export function EvaluationDiffDrawer({
  baseJob,
  candidateJob,
  onClose,
}: EvaluationDiffDrawerProps) {
  const [filter, setFilter] = useState<'all' | 'regressed' | 'improved' | 'unchanged'>('all');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const diff = useMemo(
    () => compareEvaluationRuns(baseJob, candidateJob),
    [baseJob, candidateJob]
  );

  const visibleSamples = useMemo(() => {
    if (filter === 'all') return diff.rows;
    return diff.rows.filter((s) => s.status === filter);
  }, [diff.rows, filter]);

  const baseMod = MODALITY_META[baseJob.modality || 'text'];
  const candMod = MODALITY_META[candidateJob.modality || 'text'];

  const formatSigned = (val: number, suffix = '') => {
    const sign = val > 0 ? '+' : '';
    return `${sign}${val}${suffix}`;
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[1px] flex justify-end">
      <div className="bg-slate-50 w-full max-w-6xl h-full flex flex-col border-l border-slate-200 shadow-2xl">
        {/* 顶栏 */}
        <div className="bg-white px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-blue-600 shrink-0" />
              <h3 className="text-base font-semibold text-slate-900 truncate">
                跨实验回归对比（Experiment Diff）
              </h3>
            </div>
            <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-slate-800 truncate max-w-[260px]">
                基线：{baseJob.name}
              </span>
              <span className="text-[11px] text-slate-400">({baseMod.shortLabel})</span>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-medium text-blue-700 truncate max-w-[260px]">
                候选：{candidateJob.name}
              </span>
              <span className="text-[11px] text-slate-400">({candMod.shortLabel})</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭实验对比"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* 回归放量门禁结论横幅 */}
          <div
            className={`px-4 py-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
              diff.gateStatus === 'pass'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : diff.gateStatus === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {diff.gateStatus === 'pass' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : diff.gateStatus === 'warning' ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <div>
                <span className="font-semibold">
                  {diff.gateStatus === 'pass'
                    ? '回归门禁通过（建议放量上线）'
                    : diff.gateStatus === 'warning'
                      ? '检测到局部指标波动（建议人工抽检退化样本）'
                      : '检测到明显质量退化（门禁拦截上线）'}
                </span>
                <span className="ml-2 opacity-85">{diff.gateReason}</span>
              </div>
            </div>
            <span className="tabular-nums font-medium">
              对齐样本：{diff.rows.length} 条（提升 {diff.improvedCount} · 退化 {diff.regressedCount} · 持平{' '}
              {diff.unchangedCount}）
            </span>
          </div>

          {/* 4 格 Delta KPI */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">主模型综合分变化</div>
              <div
                className={`text-xl font-bold mt-1 tabular-nums ${
                  diff.scoreDelta > 0
                    ? 'text-emerald-700'
                    : diff.scoreDelta < 0
                      ? 'text-rose-600'
                      : 'text-slate-800'
                }`}
              >
                {formatSigned(diff.scoreDelta, ' 分')}
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {baseJob.accuracyScore} → {candidateJob.accuracyScore}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">样本通过率变化</div>
              <div
                className={`text-xl font-bold mt-1 tabular-nums ${
                  diff.passRateDelta > 0
                    ? 'text-emerald-700'
                    : diff.passRateDelta < 0
                      ? 'text-rose-600'
                      : 'text-slate-800'
                }`}
              >
                {formatSigned(diff.passRateDelta, '%')}
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {baseJob.passRate ?? 0}% → {candidateJob.passRate ?? 0}%
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">平均延迟变化</div>
              <div
                className={`text-xl font-bold mt-1 tabular-nums ${
                  diff.latencyDeltaMs < 0
                    ? 'text-emerald-700'
                    : diff.latencyDeltaMs > 0
                      ? 'text-amber-700'
                      : 'text-slate-800'
                }`}
              >
                {formatSigned(diff.latencyDeltaMs, ' ms')}
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {baseJob.avgLatencyMs}ms → {candidateJob.avgLatencyMs}ms
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">退化 / 提升样本</div>
              <div className="text-xl font-bold mt-1 tabular-nums">
                <span className="text-rose-600">{diff.regressedCount}</span>
                <span className="text-slate-300 mx-1">/</span>
                <span className="text-emerald-700">{diff.improvedCount}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                成本变化：{formatSigned(diff.costDeltaUsd, ' USD')}
              </div>
            </div>
          </div>

          {/* 逐样本筛选条 */}
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-sm font-semibold text-slate-900">逐样本得分与输出变更明细</h4>
            <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-1 text-xs">
              {(
                [
                  ['all', `全部 (${diff.rows.length})`],
                  ['regressed', `退化 (${diff.regressedCount})`],
                  ['improved', `提升 (${diff.improvedCount})`],
                  ['unchanged', `持平 (${diff.unchangedCount})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                    filter === id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* 样本对照卡片 */}
          {visibleSamples.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              {diff.rows.length === 0
                ? '两次实验无可对齐的共同样本（建议选择同一基准集或数据集下的两次实验进行回归对比）。'
                : '当前筛选条件下无匹配样本。'}
            </div>
          ) : (
            <div className="space-y-3">
              {visibleSamples.map((s, idx) => {
                const baseImg = sanitizeMediaUrl(resolveEvalAssetUrl(s.baseMediaUrl)) || '';
                const candImg = sanitizeMediaUrl(resolveEvalAssetUrl(s.candidateMediaUrl)) || '';
                const isAudioBase = baseImg.startsWith('data:audio/') || /\.(mp3|wav|ogg)$/i.test(baseImg);
                const isAudioCand = candImg.startsWith('data:audio/') || /\.(mp3|wav|ogg)$/i.test(candImg);

                return (
                  <div
                    key={s.key}
                    className={`bg-white border rounded-xl overflow-hidden text-xs ${
                      s.status === 'regressed'
                        ? 'border-rose-200'
                        : s.status === 'improved'
                          ? 'border-emerald-200'
                          : 'border-slate-200'
                    }`}
                  >
                    <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-slate-400 tabular-nums">#{idx + 1}</span>
                        <span className="font-medium text-slate-800 truncate">{s.input}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="text-slate-500">
                          {s.baseScore} → <strong className="text-slate-900">{s.candidateScore}</strong>
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 font-semibold px-2 py-0.5 rounded-md ${
                            s.status === 'improved'
                              ? 'bg-emerald-50 text-emerald-700'
                              : s.status === 'regressed'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {s.status === 'improved' ? (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          ) : s.status === 'regressed' ? (
                            <ArrowDownRight className="w-3.5 h-3.5" />
                          ) : (
                            <Minus className="w-3 h-3" />
                          )}
                          {formatSigned(s.scoreDelta, ' 分')}
                        </span>
                      </div>
                    </div>

                    <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-mono font-semibold text-slate-700">
                            基线 · {baseJob.modelId}
                          </span>
                          <span className={s.basePassed ? 'text-emerald-700 font-medium' : 'text-rose-600 font-medium'}>
                            {s.baseScore} 分 · {s.basePassed ? '通过' : '未通过'}
                          </span>
                        </div>
                        {baseImg &&
                          (isAudioBase ? (
                            <audio controls src={baseImg} className="w-full h-9" />
                          ) : (
                            <img
                              src={baseImg}
                              alt="基线多模态输出"
                              className="w-full h-44 object-cover rounded-lg border border-slate-200"
                            />
                          ))}
                        <div className="text-slate-700 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
                          {s.baseOutput}
                        </div>
                      </div>

                      <div className="rounded-lg border border-blue-200/80 bg-blue-50/20 p-3 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-mono font-semibold text-blue-900">
                            候选 · {candidateJob.modelId}
                          </span>
                          <span
                            className={
                              s.candidatePassed ? 'text-emerald-700 font-medium' : 'text-rose-600 font-medium'
                            }
                          >
                            {s.candidateScore} 分 · {s.candidatePassed ? '通过' : '未通过'}
                          </span>
                        </div>
                        {candImg &&
                          (isAudioCand ? (
                            <audio controls src={candImg} className="w-full h-9" />
                          ) : (
                            <img
                              src={candImg}
                              alt="候选多模态输出"
                              className="w-full h-44 object-cover rounded-lg border border-slate-200"
                            />
                          ))}
                        <div className="text-slate-800 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
                          {s.candidateOutput}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
