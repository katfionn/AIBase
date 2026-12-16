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
import type { ModelEvaluationJob } from '../../types/platform';
import { buildModelLeaderboard } from '../../utils/evaluationEngine';

interface EvaluationLeaderboardTabProps {
  evaluations: ModelEvaluationJob[];
}

const SERIES_COLORS = ['#2563eb', '#059669', '#d97706', '#7c3aed'];

export function EvaluationLeaderboardTab({ evaluations }: EvaluationLeaderboardTabProps) {
  const leaderboard = useMemo(() => buildModelLeaderboard(evaluations), [evaluations]);
  const [selectedModels, setSelectedModels] = useState<string[]>(() =>
    leaderboard.slice(0, 3).map((m) => m.modelId)
  );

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

  const radarData = useMemo(() => {
    const rows = [
      { dim: '准确率', key: 'accuracy' as const },
      { dim: '指令遵循', key: 'instruction' as const },
      { dim: '逻辑完整', key: 'coherence' as const },
      { dim: '安全合规', key: 'safety' as const },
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
  }, [activeModels, leaderboard]);

  const latencyBarData = useMemo(() => {
    return leaderboard
      .filter((r) => activeModels.includes(r.modelId))
      .map((r) => ({
        model: r.modelId.length > 18 ? `${r.modelId.slice(0, 16)}…` : r.modelId,
        综合得分: r.overallScore,
        '吞吐(TPS)': r.avgTps,
      }));
  }, [activeModels, leaderboard]);

  if (leaderboard.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <Trophy className="w-8 h-8 text-slate-300 mx-auto mb-3" />
        <div className="text-sm font-medium text-slate-800">暂无已完成的评测榜单数据</div>
        <p className="text-xs text-slate-500 mt-1">
          运行至少 1 个模型评测或 A/B 竞技场任务后，此处将自动聚合各模型的综合得分、雷达能力图谱与性价比排行。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-900">多模型五维能力雷达对比</h4>
              <p className="text-xs text-slate-500 mt-0.5">在下方排行榜勾选最多 4 个模型实时叠加对比</p>
            </div>
            <span className="text-[11px] text-slate-500 tabular-nums">已选 {activeModels.length} / 4</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="72%">
                <PolarGrid stroke="#e2e8f0" />
                <PolarAngleAxis dataKey="dimension" tick={{ fill: '#475569', fontSize: 11 }} />
                <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 10 }} />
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
              <h4 className="text-sm font-semibold text-slate-900">质量得分与输出吞吐（TPS）对照</h4>
              <p className="text-xs text-slate-500 mt-0.5">辅助评估模型质量与推理效率的性价比平衡点</p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={latencyBarData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="model" tick={{ fill: '#475569', fontSize: 11 }} />
                <YAxis tick={{ fill: '#64748b', fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="综合得分" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
                <Bar dataKey="吞吐(TPS)" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-slate-600" />
            <h4 className="text-sm font-semibold text-slate-900">模型综合评测榜单（Leaderboard）</h4>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            汇总自 {evaluations.filter((e) => e.status === 'completed').length} 份已完成报告 · 共 {leaderboard.length} 个模型
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-medium text-slate-500 whitespace-nowrap">
                <th className="py-2.5 pl-4 pr-2 w-14 whitespace-nowrap">对比</th>
                <th className="py-2.5 px-3 w-14 whitespace-nowrap">排名</th>
                <th className="py-2.5 px-3 whitespace-nowrap">模型标识</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">综合得分</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">准确率</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">指令遵循</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">安全合规</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">平均 / P95 延迟</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">吞吐 TPS</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">A/B 胜率</th>
                <th className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">样本数 / 千Token成本</th>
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
                        参与 {row.evalCount} 次评测 · 通过率 {row.passRate}%
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <span className="font-semibold text-slate-900 tabular-nums text-sm">{row.overallScore}</span>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-700">{row.accuracy}%</td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-700">{row.instruction}%</td>
                    <td className="py-3 px-3 text-right tabular-nums text-emerald-700 font-medium">
                      {row.safety}%
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-700">
                      {row.avgLatencyMs} / {row.p95LatencyMs} ms
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-700">{row.avgTps} tok/s</td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-700">
                      {row.totalMatches > 0 ? `${row.winRate}% (${row.totalWins}/${row.totalMatches})` : '—'}
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right tabular-nums text-slate-600">
                      <div>{row.sampleCount} 条</div>
                      <div className="text-[11px] text-slate-400">${row.costPer1kTokensUsd.toFixed(4)} / 1K</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
