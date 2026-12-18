import { useMemo, useState } from 'react';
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
import { Award, CheckSquare, Square, Trophy } from 'lucide-react';
import type { EvaluationModality, ModelEvaluationJob } from '../../types/platform';
import {
  ALL_EVALUATION_MODALITIES,
  buildModelLeaderboard,
  MODALITY_META,
  type ModelLeaderboardRow,
} from '../../utils/evaluationEngine';

interface EvaluationLeaderboardTabProps {
  evaluations: ModelEvaluationJob[];
}

const SERIES_COLORS = ['#2563eb', '#059669', '#d97706', '#7c3aed'];

function formatModalityKeyMetric(row: ModelLeaderboardRow, modalityFilter: 'all' | EvaluationModality): string {
  const m = row.modalityMetricsAvg;
  const targetMod = modalityFilter === 'all' ? row.modalities[0] || 'text' : modalityFilter;
  if (targetMod === 'image_gen' && m) {
    return `Gecko ${m.semanticCoverage ?? row.accuracy}% · 美学 ${m.aestheticScore ?? row.coherence}`;
  }
  if (targetMod === 'audio' && m) {
    const parts: string[] = [];
    if (m.mosScore !== undefined) parts.push(`MOS ${m.mosScore}`);
    if (m.cer !== undefined) parts.push(`CER ${m.cer}%`);
    if (m.rtf !== undefined) parts.push(`RTF ${m.rtf}`);
    return parts.join(' · ') || `${row.avgLatencyMs}ms`;
  }
  if (targetMod === 'video_gen' && m) {
    return `时序 ${m.temporalConsistency ?? row.coherence} · 物理 ${m.physicsPlausibility ?? row.instruction}`;
  }
  if (targetMod === 'retrieval' && m) {
    return `R@K ${m.recallAtK ?? row.accuracy}% · MRR ${m.mrr ?? '—'} · NDCG ${m.ndcgAtK ?? row.coherence}%`;
  }
  if (targetMod === 'vision' && m) {
    return `OCR ${m.ocrAccuracy ?? row.accuracy}% · 幻觉率 ${m.hallucinationRate ?? 0}%`;
  }
  return row.avgTps > 0 ? `${row.avgTps} tok/s` : `${row.avgLatencyMs} ms`;
}

export function EvaluationLeaderboardTab({ evaluations }: EvaluationLeaderboardTabProps) {
  const [modalityFilter, setModalityFilter] = useState<'all' | EvaluationModality>('all');
  const leaderboard = useMemo(
    () => buildModelLeaderboard(evaluations, modalityFilter),
    [evaluations, modalityFilter]
  );
  const [selectedModels, setSelectedModels] = useState<string[]>([]);

  const activeModels = useMemo(() => {
    const valid = selectedModels.filter((id) => leaderboard.some((r) => r.modelId === id));
    if (valid.length > 0) return valid.slice(0, 4);
    return leaderboard.slice(0, Math.min(3, leaderboard.length)).map((r) => r.modelId);
  }, [selectedModels, leaderboard]);

  const toggleModelSelection = (modelId: string) => {
    setSelectedModels((prev) => {
      const current = prev.length > 0 ? prev : activeModels;
      if (current.includes(modelId)) {
        return current.length > 1 ? current.filter((id) => id !== modelId) : current;
      }
      if (current.length >= 4) {
        return [...current.slice(1), modelId];
      }
      return [...current, modelId];
    });
  };

  const dimLabels =
    modalityFilter === 'all'
      ? { accuracy: '核心准确度', instruction: '指令/规范遵循', coherence: '完整/质量度', safety: '安全合规' }
      : MODALITY_META[modalityFilter].dimensionLabels;

  const radarData = useMemo(() => {
    const rows = [
      { dim: dimLabels.accuracy, key: 'accuracy' as const },
      { dim: dimLabels.instruction, key: 'instruction' as const },
      { dim: dimLabels.coherence, key: 'coherence' as const },
      { dim: dimLabels.safety, key: 'safety' as const },
      { dim: '通过率', key: 'passRate' as const },
    ];
    return rows.map((row) => {
      const entry: Record<string, string | number> = { dimension: row.dim };
      for (const mId of activeModels) {
        const found = leaderboard.find((l) => l.modelId === mId);
        entry[mId] = found ? found[row.key] : 0;
      }
      return entry;
    });
  }, [activeModels, leaderboard, dimLabels]);

  const eloBarData = useMemo(() => {
    return leaderboard
      .filter((r) => activeModels.includes(r.modelId))
      .map((r) => ({
        model: r.modelId.length > 18 ? `${r.modelId.slice(0, 16)}…` : r.modelId,
        'Elo 评分': r.eloRating,
        综合得分: r.overallScore,
      }));
  }, [activeModels, leaderboard]);

  const completedCount = evaluations.filter(
    (e) => e.status === 'completed' && (modalityFilter === 'all' || (e.modality || 'text') === modalityFilter)
  ).length;

  return (
    <div className="space-y-4">
      {/* 7 态模态切换 Segmented Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setModalityFilter('all');
              setSelectedModels([]);
            }}
            className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              modalityFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            全部模态榜单
          </button>
          {ALL_EVALUATION_MODALITIES.map((mod) => {
            const cnt = evaluations.filter(
              (e) => e.status === 'completed' && (e.modality || 'text') === mod
            ).length;
            return (
              <button
                key={mod}
                type="button"
                onClick={() => {
                  setModalityFilter(mod);
                  setSelectedModels([]);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors tabular-nums ${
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
        <span className="text-[11px] text-slate-500 tabular-nums">
          Elo 基准分 1200（K=32）· 盲测与 A/B 裁决实时累计
        </span>
      </div>

      {leaderboard.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Trophy className="w-8 h-8 text-slate-300 mx-auto mb-3" />
          <div className="text-sm font-medium text-slate-800">
            当前模态暂无已完成评测榜单数据
          </div>
          <p className="text-xs text-slate-500 mt-1">
            运行该模态下的模型评测或盲测 A/B 竞技场任务后，此处将自动聚合 Elo 天梯、多维能力雷达与模态指标排行。
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    {modalityFilter === 'all'
                      ? '全模态五维能力雷达对比'
                      : `${MODALITY_META[modalityFilter].label} · 专属五维雷达`}
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">在下方天梯勾选最多 4 个模型实时叠加对比</p>
                </div>
                <span className="text-[11px] text-slate-500 tabular-nums">已选 {activeModels.length} / 4</span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="66%">
                    <PolarGrid stroke="#e2e8f0" />
                    <PolarAngleAxis dataKey="dimension" tick={{ fill: '#475569', fontSize: 11 }} />
                    <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                    {activeModels.map((mId, idx) => (
                      <Radar
                        key={mId}
                        name={mId}
                        dataKey={mId}
                        stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                        fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                        fillOpacity={0.14}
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
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">竞技场 Elo 天梯评分对照</h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    综合 A/B 胜负场与人工盲测 GSB 投票结果动态计算
                  </p>
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={eloBarData} margin={{ top: 8, right: 12, left: -8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="model" tick={{ fill: '#475569', fontSize: 11 }} />
                    <YAxis domain={[1050, 'auto']} tick={{ fill: '#64748b', fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="Elo 评分" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-slate-600" />
                <h4 className="text-sm font-semibold text-slate-900">
                  {modalityFilter === 'all'
                    ? '全模态模型评测与 Elo 天梯榜'
                    : `${MODALITY_META[modalityFilter].label} 专项天梯榜`}
                </h4>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                汇总自 {completedCount} 份已完成报告 · 共 {leaderboard.length} 个模型
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-medium text-slate-500 whitespace-nowrap">
                    <th className="py-2.5 pl-4 pr-2 w-12 whitespace-nowrap">对比</th>
                    <th className="py-2.5 px-3 w-12 whitespace-nowrap">排名</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">模型标识 / 模态</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Elo 天梯</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">综合得分</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">{dimLabels.accuracy}</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">{dimLabels.safety}</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">模态关键指标</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">平均 / P95 延迟</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">A/B 胜率</th>
                    <th className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">样本数 / 单次成本</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leaderboard.map((row, idx) => {
                    const checked = activeModels.includes(row.modelId);
                    const colorIdx = activeModels.indexOf(row.modelId);
                    return (
                      <tr
                        key={row.modelId}
                        onClick={() => toggleModelSelection(row.modelId)}
                        className={`cursor-pointer transition-colors ${
                          checked ? 'bg-blue-50/35 hover:bg-blue-50/55' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3 pl-4 pr-2">
                          {checked ? (
                            <CheckSquare
                              className="w-4 h-4"
                              style={{ color: SERIES_COLORS[colorIdx % SERIES_COLORS.length] }}
                            />
                          ) : (
                            <Square className="w-4 h-4 text-slate-300" />
                          )}
                        </td>
                        <td className="py-3 px-3 font-semibold tabular-nums text-slate-700">#{idx + 1}</td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900 font-mono text-[12px]">{row.modelId}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {row.modalities.map((m) => MODALITY_META[m].shortLabel).join(' / ')} · {row.evalCount} 次评测 · 通过率 {row.passRate}%
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          <span
                            className={`font-bold text-sm ${
                              row.eloRating >= 1210
                                ? 'text-blue-700'
                                : row.eloRating < 1190
                                  ? 'text-slate-600'
                                  : 'text-slate-900'
                            }`}
                          >
                            {row.eloRating}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <span className="font-semibold text-slate-900 tabular-nums">{row.overallScore}</span>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700">{row.accuracy}%</td>
                        <td className="py-3 px-3 text-right tabular-nums text-emerald-700 font-medium">
                          {row.safety}%
                        </td>
                        <td className="py-3 px-3 text-slate-700 tabular-nums whitespace-nowrap">
                          {formatModalityKeyMetric(row, modalityFilter)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                          {row.avgLatencyMs} / {row.p95LatencyMs} ms
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                          {row.totalMatches > 0 ? `${row.winRate}% (${row.totalWins}/${row.totalMatches})` : '—'}
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right tabular-nums text-slate-600 whitespace-nowrap">
                          <div>{row.sampleCount} 条</div>
                          <div className="text-[11px] text-slate-400">
                            ${row.avgCostPerEvalUsd.toFixed(4)} / 次
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
