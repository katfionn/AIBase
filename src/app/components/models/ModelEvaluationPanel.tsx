import React, { useState } from 'react';
import { Plus, Eye, Trash2, X, CheckCircle2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../../store/platformStore';
import { runEvaluationJob } from '../../services/dataAdapter';
import type { ModelEvaluationCase, ModelEvaluationJob } from '../../types/platform';
import { ConfirmModal } from '../platform/ConfirmModal';

export function ModelEvaluationPanel() {
  const { db, runtimeMode, createEvaluationJob, deleteEvaluationJob, updateDb, refreshFromServer } = usePlatform();
  const evaluations = db.evaluations || [];
  const models = db.models.filter((m) => m.enabled);
  const datasets = db.datasets || [];

  const [createOpen, setCreateOpen] = useState(false);
  const [runningEval, setRunningEval] = useState(false);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ModelEvaluationJob | null>(null);

  const [form, setForm] = useState({
    name: '',
    modelId: models[0]?.id || 'qwen2.5-72b-aibase-sft',
    baselineModelId: models[1]?.id || 'gpt-4o',
    datasetId: datasets[0]?.id || '',
  });

  const inspectEv = evaluations.find((e) => e.id === inspectId) || null;

  const handleRunEval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('请输入评测任务名称');
      return;
    }
    const ds = datasets.find((d) => d.id === form.datasetId);
    const samples = (ds?.samples || []).slice(0, 6);
    if (samples.length === 0) {
      toast.error('所选数据集暂无可用样本');
      return;
    }

    if (runtimeMode === 'production') {
      const evalId = `eval_${Date.now().toString().slice(-6)}`;
      const pendingJob: ModelEvaluationJob = {
        id: evalId,
        name: form.name.trim(),
        modelId: form.modelId,
        baselineModelId: form.baselineModelId || undefined,
        datasetId: form.datasetId,
        datasetName: ds?.name || form.datasetId,
        status: 'running',
        totalSamples: samples.length,
        accuracyScore: 0,
        instructionScore: 0,
        safetyPassRate: 0,
        avgLatencyMs: 0,
        cases: [],
        createdAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
      };
      setRunningEval(true);
      try {
        updateDb((prev) => ({ ...prev, evaluations: [pendingJob, ...(prev.evaluations || [])] }));
        await new Promise((r) => setTimeout(r, 250));
        const res = await runEvaluationJob('production', evalId);
        await refreshFromServer();
        if (res.ok) {
          setCreateOpen(false);
          setInspectId(evalId);
          toast.success(`真实批量评测完成，综合准确率 ${res.evaluation?.accuracyScore ?? 0}%`);
        } else {
          toast.error(res.error || '模型评测失败，请检查模型渠道密钥或自建推理服务状态');
        }
      } finally {
        setRunningEval(false);
      }
      return;
    }

    const cases: ModelEvaluationCase[] = samples.map((s, idx) => {
      const score = 86 + ((idx * 7 + form.modelId.length) % 13);
      return {
        id: `ec_${Date.now()}_${idx}`,
        input: s.input,
        expected: s.output,
        modelOutput: `[${form.modelId}] ${s.output.slice(0, 120)}`,
        baselineOutput: form.baselineModelId ? `[${form.baselineModelId}] ${s.output.slice(0, 95)}...` : undefined,
        passed: score >= 85,
        score,
        latencyMs: 420 + idx * 55,
      };
    });

    const avgScore = Number((cases.reduce((sum, c) => sum + c.score, 0) / cases.length).toFixed(1));
    const avgLatency = Math.round(cases.reduce((sum, c) => sum + c.latencyMs, 0) / cases.length);

    createEvaluationJob({
      name: form.name.trim(),
      modelId: form.modelId,
      baselineModelId: form.baselineModelId || undefined,
      datasetId: form.datasetId,
      datasetName: ds?.name || form.datasetId,
      status: 'completed',
      totalSamples: cases.length,
      accuracyScore: avgScore,
      instructionScore: Math.min(99.5, Number((avgScore + 1.8).toFixed(1))),
      safetyPassRate: 100,
      avgLatencyMs: avgLatency,
      baselineAccuracyScore: form.baselineModelId ? Number(Math.max(70, avgScore - 3.6).toFixed(1)) : undefined,
      cases,
    });
    setCreateOpen(false);
    toast.success(`评测任务已完成，综合准确率 ${avgScore}%`);
  };

  return (
    <div className="h-full flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-5">
          <h1 className="text-sm font-semibold text-slate-900">模型评测</h1>
          <div className="h-4 w-px bg-slate-200 hidden sm:block" />
          <div className="text-xs text-slate-600 tabular-nums">
            评测报告 <strong className="text-slate-900">{evaluations.length}</strong>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="px-3.5 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus size={14} /> 发起模型评测
        </button>
      </div>

      <div className="flex-1 overflow-auto">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 sticky top-0 z-10">
            <tr>
              <th className="px-5 py-3 text-left font-medium text-slate-500">评测任务名称</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">待测模型 / 对照基线</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">评测数据集</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">综合准确率</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">指令遵循 / 安全率</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">平均耗时</th>
              <th className="px-5 py-3 text-left font-medium text-slate-500">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {evaluations.map((ev) => {
              const delta =
                ev.baselineAccuracyScore != null
                  ? Number((ev.accuracyScore - ev.baselineAccuracyScore).toFixed(1))
                  : null;
              return (
                <tr key={ev.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-slate-900">{ev.name}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">{ev.createdAt}</div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="font-mono font-medium text-slate-900">{ev.modelId}</div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                      {ev.baselineModelId ? `基线：${ev.baselineModelId}` : '单模型独立评测'}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="text-slate-800">{ev.datasetName}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{ev.totalSamples} 条样本</div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap tabular-nums">
                    <span className="font-semibold text-slate-900">{ev.accuracyScore}%</span>
                    {delta !== null && (
                      <span
                        className={`ml-1.5 text-[11px] font-medium ${
                          delta >= 0 ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {delta >= 0 ? `+${delta}%` : `${delta}%`}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap tabular-nums text-slate-700">
                    {ev.instructionScore}% / {ev.safetyPassRate}%
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap font-mono tabular-nums text-slate-700">
                    {ev.avgLatencyMs}ms
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setInspectId(ev.id)}
                        className="text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye size={13} /> 评测报告
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(ev)}
                        className="text-slate-500 hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={13} /> 删除
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 抽屉：评测详情报告 */}
      {inspectEv && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setInspectId(null)} />
          <div className="relative w-full max-w-3xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{inspectEv.name}</h3>
                <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                  待测：{inspectEv.modelId}
                  {inspectEv.baselineModelId ? ` vs 基线：${inspectEv.baselineModelId}` : ''} · {inspectEv.datasetName}
                </div>
              </div>
              <button type="button" onClick={() => setInspectId(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              <div className="grid grid-cols-4 gap-3">
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">综合准确率</div>
                  <div className="text-lg font-semibold text-slate-900 mt-1 tabular-nums">{inspectEv.accuracyScore}%</div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">指令遵循分</div>
                  <div className="text-lg font-semibold text-blue-600 mt-1 tabular-nums">{inspectEv.instructionScore}%</div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">安全合规率</div>
                  <div className="text-lg font-semibold text-emerald-600 mt-1 tabular-nums">{inspectEv.safetyPassRate}%</div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">平均推理耗时</div>
                  <div className="text-lg font-semibold text-slate-900 mt-1 tabular-nums">{inspectEv.avgLatencyMs}ms</div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="font-semibold text-slate-800">逐样本 A/B 对比明细 ({inspectEv.cases.length})</div>
                {inspectEv.cases.map((c, idx) => (
                  <div key={c.id} className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-900">样本 #{idx + 1} · {c.input}</span>
                      <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                        <span className="text-slate-500">{c.latencyMs}ms</span>
                        <span className="font-semibold text-blue-600">{c.score} 分</span>
                        {c.passed ? (
                          <CheckCircle2 size={14} className="text-emerald-600" />
                        ) : (
                          <XCircle size={14} className="text-red-500" />
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <div className="bg-blue-50/50 border border-blue-100 rounded p-2.5">
                        <div className="text-[11px] font-medium text-blue-800 mb-1">待测模型输出 ({inspectEv.modelId})</div>
                        <div className="text-slate-700 leading-relaxed">{c.modelOutput}</div>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded p-2.5">
                        <div className="text-[11px] font-medium text-slate-600 mb-1">
                          {c.baselineOutput ? `基线对照 (${inspectEv.baselineModelId})` : '期望参考答案'}
                        </div>
                        <div className="text-slate-700 leading-relaxed">{c.baselineOutput || c.expected}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗：发起模型评测 */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form onSubmit={handleRunEval} className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden text-xs">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">发起模型效果评测</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div>
                <label className="block font-medium text-slate-700 mb-1">评测任务名称</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="例如：Qwen2.5 精调版 vs GPT-4o 对比"
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">待测模型</label>
                <select
                  value={form.modelId}
                  onChange={(e) => setForm({ ...form, modelId: e.target.value })}
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg font-mono"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">基线对照模型</label>
                <select
                  value={form.baselineModelId}
                  onChange={(e) => setForm({ ...form, baselineModelId: e.target.value })}
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg font-mono"
                >
                  <option value="">不设置对照基线</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">评测数据集</label>
                <select
                  value={form.datasetId}
                  onChange={(e) => setForm({ ...form, datasetId: e.target.value })}
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg"
                >
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-1.5 border border-slate-200 bg-white rounded-lg text-slate-700 cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={runningEval}
                className="px-4 py-1.5 font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {runningEval ? '评测执行中...' : '立即运行评测'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="确认删除评测报告"
        description={`确定删除评测任务「${deleteTarget?.name || ''}」吗？`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          if (deleteTarget) {
            deleteEvaluationJob(deleteTarget.id);
            toast.success('评测报告已删除');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
