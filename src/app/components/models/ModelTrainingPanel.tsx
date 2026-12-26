import React, { useState } from 'react';
import {
  Plus,
  X,
  Eye,
  Play,
  Pause,
  CheckCircle2,
  Trash2,
  Rocket,
  BookmarkPlus,
  Terminal,
  ClipboardCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { toast } from 'sonner';
import { usePlatform } from '../../store/platformStore';
import { runTrainingAction } from '../../services/dataAdapter';
import type { ModelTrainingJob } from '../../types/platform';
import { ConfirmModal } from '../platform/ConfirmModal';
import { inferModalityFromModel } from '../../utils/multimodalEvaluation';
import { GroupedModelSelect } from './GroupedModelSelect';
import { ProviderIcon } from './ProviderIcon';
import { normalizeModelConfig } from '../../utils/modelConfigRegistry';
import { GlassSelect } from '../obsidian/GlassSelect';

const METHOD_LABEL: Record<ModelTrainingJob['method'], string> = {
  sft_full: '全量微调 SFT',
  lora: 'LoRA 微调',
  qlora: 'QLoRA 量化微调',
  dpo: 'DPO 偏好对齐',
};

const STATUS_META: Record<ModelTrainingJob['status'], { label: string; cls: string }> = {
  queued: { label: '排队中', cls: 'bg-slate-100 text-slate-600' },
  running: { label: '训练中', cls: 'bg-blue-50 text-blue-700' },
  paused: { label: '已暂停', cls: 'bg-amber-50 text-amber-700' },
  completed: { label: '已完成', cls: 'bg-emerald-50 text-emerald-700' },
  failed: { label: '已失败', cls: 'bg-red-50 text-red-700' },
};

interface Props {
  onJumpToDeploy: (modelId: string, jobId: string) => void;
}

export function ModelTrainingPanel({ onJumpToDeploy }: Props) {
  const {
    db,
    runtimeMode,
    currentUser,
    createTrainingJob,
    updateTrainingJobStatus,
    registerTrainedModel,
    deleteTrainingJob,
    refreshFromServer,
    launchEvaluationWithIntent,
  } = usePlatform();

  const handleEvalTrainingJob = (job: ModelTrainingJob) => {
    const baseModel = db.models.find((m) => m.id === job.baseModelId);
    const modality = baseModel ? inferModalityFromModel(baseModel) : 'text';
    const targetIds = Array.from(new Set([job.outputModelId, job.baseModelId].filter(Boolean)));
    const hasDs = Boolean(job.datasetId && db.datasets.some((d) => d.id === job.datasetId));
    launchEvaluationWithIntent({
      modality,
      targetModelIds: targetIds,
      datasetSource: hasDs ? 'custom_dataset' : 'builtin_benchmark',
      datasetId: hasDs ? job.datasetId : undefined,
      name: `${job.outputModelId} vs ${job.baseModelId} 微调效果对比`,
      sourceModule: 'training',
    });
    toast.success('已预填微调产物与基座模型 A/B 评测');
  };
  const [actionBusy, setActionBusy] = useState(false);

  const jobs = db.trainingJobs || [];
  const nodes = db.computeNodes || [];
  const datasets = db.datasets || [];
  const llmModels = db.models.filter((m) => m.type === '语言模型');
  const openSourceLlms = llmModels.filter((m) => normalizeModelConfig(m).isOpenSource);

  const [createOpen, setCreateOpen] = useState(false);
  const [inspectJobId, setInspectJobId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ModelTrainingJob | null>(null);

  const [form, setForm] = useState({
    name: '',
    method: 'lora' as ModelTrainingJob['method'],
    baseModelId: openSourceLlms[0]?.id || '',
    outputModelId: '',
    datasetId: datasets[0]?.id || '',
    datasetVersion: datasets[0]?.versions?.[0]?.version || 'v1.0',
    distributionMode: 'multi_node' as 'single_node' | 'multi_node',
    distributedFramework: 'DeepSpeed ZeRO-3' as ModelTrainingJob['distributedFramework'],
    nodeIds: nodes.slice(0, 2).map((n) => n.id),
    gpusPerNode: 4,
    learningRate: 0.00015,
    batchSize: 64,
    epochs: 3,
    maxSeqLen: 8192,
    loraRank: 32,
    loraAlpha: 64,
    warmupRatio: 0.05,
    gradAccumSteps: 4,
    saveSteps: 200,
  });

  const inspectJob = jobs.find((j) => j.id === inspectJobId) || null;

  const toggleNode = (nodeId: string) => {
    setForm((prev) => {
      if (prev.distributionMode === 'single_node') {
        return { ...prev, nodeIds: [nodeId] };
      }
      const next = prev.nodeIds.includes(nodeId)
        ? prev.nodeIds.filter((id) => id !== nodeId)
        : [...prev.nodeIds, nodeId];
      return { ...prev, nodeIds: next };
    });
  };

  const handleDatasetChange = (dsId: string) => {
    const ds = datasets.find((d) => d.id === dsId);
    setForm((prev) => ({
      ...prev,
      datasetId: dsId,
      datasetVersion: ds?.versions?.[0]?.version || 'v1.0',
    }));
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.outputModelId.trim()) {
      toast.error('请填写训练任务名称与产出模型 ID');
      return;
    }
    if (!form.baseModelId) {
      toast.error('请选择一个开源底座模型（仅开源模型可进行私有算力微调）');
      return;
    }
    const pickedBase = db.models.find((m) => m.id === form.baseModelId);
    if (pickedBase && !normalizeModelConfig(pickedBase).isOpenSource) {
      toast.error(`「${pickedBase.id}」为闭源模型，无法获取权重用于私有微调训练，请改选开源底座模型`);
      return;
    }
    if (form.nodeIds.length === 0) {
      toast.error('请至少选择 1 台物理机算力节点');
      return;
    }
    if (form.distributionMode === 'multi_node' && form.nodeIds.length < 2) {
      toast.error('多机分布式训练需至少勾选 2 台物理机节点');
      return;
    }
    const ds = datasets.find((d) => d.id === form.datasetId);
    const totalGpus = form.nodeIds.length * form.gpusPerNode;
    const totalSteps = Math.max(200, form.epochs * 300);
    const nodeNames = form.nodeIds
      .map((id) => nodes.find((n) => n.id === id)?.name || id)
      .join(', ');

    createTrainingJob({
      name: form.name.trim(),
      method: form.method,
      baseModelId: form.baseModelId,
      outputModelId: form.outputModelId.trim(),
      datasetId: form.datasetId,
      datasetName: ds?.name || '自定义语料集',
      datasetVersion: form.datasetVersion,
      distributionMode: form.distributionMode,
      distributedFramework: form.distributedFramework,
      nodeIds: form.nodeIds,
      gpusPerNode: form.gpusPerNode,
      totalGpus,
      hyperparams: {
        learningRate: form.learningRate,
        batchSize: form.batchSize,
        epochs: form.epochs,
        maxSeqLen: form.maxSeqLen,
        loraRank: form.method === 'lora' || form.method === 'qlora' ? form.loraRank : undefined,
        loraAlpha: form.method === 'lora' || form.method === 'qlora' ? form.loraAlpha : undefined,
        warmupRatio: form.warmupRatio,
        gradAccumSteps: form.gradAccumSteps,
        saveSteps: form.saveSteps,
      },
      status: 'running',
      progressPct: 18,
      currentEpoch: Number((form.epochs * 0.18).toFixed(2)),
      currentStep: Math.round(totalSteps * 0.18),
      totalSteps,
      tokensPerSec: 12800 + totalGpus * 750,
      vramPeakGb: form.method === 'qlora' ? 38.4 : 66.2,
      metrics: [
        { step: Math.round(totalSteps * 0.06), epoch: 0.18, trainLoss: 2.34, evalLoss: 2.41, lr: form.learningRate, tokensPerSec: 12600 + totalGpus * 700 },
        { step: Math.round(totalSteps * 0.12), epoch: 0.36, trainLoss: 1.88, evalLoss: 1.96, lr: form.learningRate * 0.96, tokensPerSec: 12800 + totalGpus * 740 },
        { step: Math.round(totalSteps * 0.18), epoch: 0.54, trainLoss: 1.52, evalLoss: 1.61, lr: form.learningRate * 0.91, tokensPerSec: 12950 + totalGpus * 760 },
      ],
      logs: [
        `[Rank 0/${totalGpus - 1}] 已在节点 (${nodeNames}) 启动 ${form.distributedFramework} 分布式训练集群`,
        `加载数据集 ${ds?.name || form.datasetId}@${form.datasetVersion}，方法=${METHOD_LABEL[form.method]}，max_seq_len=${form.maxSeqLen}`,
        `Step ${Math.round(totalSteps * 0.18)}/${totalSteps} | train_loss=1.520 | eval_loss=1.610 | 显存水位正常`,
      ],
      creator: currentUser?.name || '平台管理员',
    });

    setCreateOpen(false);
    toast.success('训练任务已下发至算力集群');
  };

  const handleCompleteJob = (job: ModelTrainingJob) => {
    const lastLoss = job.metrics[job.metrics.length - 1]?.trainLoss || 0.72;
    const finalLoss = Math.max(0.22, Number((lastLoss * 0.72).toFixed(2)));
    updateTrainingJobStatus(job.id, 'completed', {
      progressPct: 100,
      currentEpoch: job.hyperparams.epochs,
      currentStep: job.totalSteps,
      metrics: [
        ...job.metrics,
        {
          step: job.totalSteps,
          epoch: job.hyperparams.epochs,
          trainLoss: finalLoss,
          evalLoss: Number((finalLoss + 0.09).toFixed(2)),
          lr: 0.00001,
          tokensPerSec: job.tokensPerSec,
        },
      ],
      logs: [
        ...job.logs,
        `Step ${job.totalSteps}/${job.totalSteps} | train_loss=${finalLoss} | 权重合并完成并已归档至模型仓库`,
      ],
    });
    toast.success('训练任务已收敛完成，可一键注册为可用模型');
  };

  return (
    <div className="h-full flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-5">
          <h1 className="text-sm font-semibold text-slate-900">模型训练</h1>
          <div className="h-4 w-px bg-slate-200 hidden sm:block" />
          <div className="flex items-center gap-4 text-xs text-slate-600 tabular-nums">
            <span>
              训练任务 <strong className="text-slate-900">{jobs.length}</strong>
            </span>
            <span>
              运行中 <strong className="text-[#2563EB]">{jobs.filter((j) => j.status === 'running').length}</strong>
            </span>
            <span>
              已完成 <strong className="text-[#059669]">{jobs.filter((j) => j.status === 'completed').length}</strong>
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="px-3.5 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus size={14} /> 新建训练任务
        </button>
      </div>

      <div className="flex-1 overflow-auto">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 sticky top-0 z-10">
            <tr>
              <th className="px-5 py-3 text-left font-medium text-slate-500">任务名称 / 产出模型</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">微调方法 / 底座</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">训练数据集</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">多机拓扑与算力</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">进度 / 最新 Loss</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">状态</th>
              <th className="px-5 py-3 text-left font-medium text-slate-500">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {jobs.map((job) => {
              const latestMetric = job.metrics[job.metrics.length - 1];
              return (
                <tr key={job.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-slate-900">{job.name}</div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5">{job.outputModelId}</div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="text-slate-800">{METHOD_LABEL[job.method]}</div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5 inline-flex items-center gap-1">
                      <ProviderIcon
                        provider={db.models.find((m) => m.id === job.baseModelId)?.provider || '自建集群'}
                        size={13}
                      />
                      <span>Base: {job.baseModelId}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="text-slate-800">{job.datasetName}</div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5">{job.datasetVersion}</div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="text-slate-800">
                      {job.distributionMode === 'multi_node' ? `多机 (${job.nodeIds.length} 节点)` : '单机'} ·{' '}
                      <span className="font-semibold tabular-nums">{job.totalGpus} GPU</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{job.distributedFramework}</div>
                  </td>
                  <td className="px-4 py-3.5 min-w-[155px]">
                    <div className="flex justify-between text-[11px] text-slate-600 tabular-nums mb-1">
                      <span>{job.progressPct}% ({job.currentStep}/{job.totalSteps})</span>
                      <span>Loss {latestMetric?.trainLoss ?? '--'}</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-blue-600 rounded-full" style={{ width: `${job.progressPct}%` }} />
                    </div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_META[job.status].cls}`}>
                      {STATUS_META[job.status].label}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setInspectJobId(job.id)}
                        className="text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye size={13} /> 监控
                      </button>
                      {job.status === 'completed' && !job.registeredModelId && (
                        <button
                          type="button"
                          onClick={() => {
                            registerTrainedModel(job.id);
                            toast.success(`已将 ${job.outputModelId} 注册至模型配置`);
                          }}
                          className="text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <BookmarkPlus size={13} /> 注册模型
                        </button>
                      )}
                      {job.status === 'completed' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleEvalTrainingJob(job)}
                            className="text-indigo-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ClipboardCheck size={13} /> 评测对比
                          </button>
                          <button
                            type="button"
                            onClick={() => onJumpToDeploy(job.outputModelId, job.id)}
                            className="text-slate-700 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Rocket size={13} /> 部署
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(job)}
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

      {/* 抽屉：训练任务监控（Loss 曲线 + 实时日志 + 注册部署） */}
      {inspectJob && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setInspectJobId(null)} />
          <div className="relative w-full max-w-2xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{inspectJob.name}</h3>
                <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                  {inspectJob.id} · {inspectJob.distributedFramework} · {inspectJob.totalGpus} GPU
                </div>
              </div>
              <button type="button" onClick={() => setInspectJobId(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              <div className="grid grid-cols-4 gap-3">
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">当前进度</div>
                  <div className="text-base font-semibold text-slate-900 mt-1 tabular-nums">{inspectJob.progressPct}%</div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">吞吐速率</div>
                  <div className="text-base font-semibold text-slate-900 mt-1 tabular-nums">
                    {inspectJob.tokensPerSec.toLocaleString()} tok/s
                  </div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">单卡峰值显存</div>
                  <div className="text-base font-semibold text-slate-900 mt-1 tabular-nums">{inspectJob.vramPeakGb} GB</div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-slate-500">Batch / LR</div>
                  <div className="text-sm font-mono font-semibold text-slate-900 mt-1 tabular-nums">
                    {inspectJob.hyperparams.batchSize} / {inspectJob.hyperparams.learningRate}
                  </div>
                </div>
              </div>

              {/* Loss 收敛曲线 */}
              <div className="border border-slate-200 rounded-lg p-4">
                <div className="font-semibold text-slate-800 mb-3">训练 / 验证 Loss 收敛曲线</div>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={inspectJob.metrics}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                      <XAxis dataKey="step" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Line type="monotone" dataKey="trainLoss" name="Train Loss" stroke="#2563EB" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="evalLoss" name="Eval Loss" stroke="#10B981" strokeWidth={2} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 节点拓扑与超参数 */}
              <div className="grid grid-cols-2 gap-3">
                <div className="border border-slate-200 rounded-lg p-3.5 space-y-1.5">
                  <div className="font-semibold text-slate-800">参与训练物理机节点</div>
                  {inspectJob.nodeIds.map((nid) => {
                    const nd = nodes.find((n) => n.id === nid);
                    return (
                      <div key={nid} className="flex justify-between font-mono text-[11px] text-slate-600">
                        <span>{nd?.name || nid}</span>
                        <span>{nd?.host || '--'} · {inspectJob.gpusPerNode} GPU</span>
                      </div>
                    );
                  })}
                </div>
                <div className="border border-slate-200 rounded-lg p-3.5 space-y-1.5">
                  <div className="font-semibold text-slate-800">核心超参数快照</div>
                  <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-600 font-mono">
                    <span>Epochs: {inspectJob.hyperparams.epochs}</span>
                    <span>SeqLen: {inspectJob.hyperparams.maxSeqLen}</span>
                    <span>GradAccum: {inspectJob.hyperparams.gradAccumSteps}</span>
                    <span>Warmup: {inspectJob.hyperparams.warmupRatio}</span>
                    {inspectJob.hyperparams.loraRank && <span>LoRA Rank: {inspectJob.hyperparams.loraRank}</span>}
                    {inspectJob.hyperparams.loraAlpha && <span>LoRA Alpha: {inspectJob.hyperparams.loraAlpha}</span>}
                  </div>
                </div>
              </div>

              {/* 训练日志流 */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 font-semibold text-slate-700">
                  <Terminal size={13} /> 分布式训练日志
                </div>
                <div className="bg-[#0F172A] text-slate-200 font-mono text-[11px] p-3.5 space-y-1.5 max-h-48 overflow-y-auto">
                  {inspectJob.logs.map((line, i) => (
                    <div key={i} className="leading-relaxed">
                      {line}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {runtimeMode === 'production' ? (
                  <>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={async () => {
                        setActionBusy(true);
                        try {
                          const res = await runTrainingAction(runtimeMode, inspectJob.id, 'start');
                          await refreshFromServer();
                          if (res.ok) toast.success(res.message);
                          else toast.error(res.message);
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded-lg inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer"
                    >
                      <Play size={13} /> 下发 SSH 训练
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={async () => {
                        setActionBusy(true);
                        try {
                          const res = await runTrainingAction(runtimeMode, inspectJob.id, 'logs');
                          await refreshFromServer();
                          if (res.ok) toast.success('已拉取远端最新训练日志');
                          else toast.error(res.message);
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700 inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer"
                    >
                      <Terminal size={13} /> 拉取远端日志
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={async () => {
                        setActionBusy(true);
                        try {
                          const res = await runTrainingAction(runtimeMode, inspectJob.id, 'stop');
                          await refreshFromServer();
                          if (res.ok) toast.success(res.message);
                          else toast.error(res.message);
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 text-xs border border-red-200 rounded-lg bg-white text-red-600 inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer"
                    >
                      <Pause size={13} /> 终止远端进程
                    </button>
                  </>
                ) : (
                  <>
                    {inspectJob.status === 'running' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            updateTrainingJobStatus(inspectJob.id, 'paused');
                            toast.info('已暂停训练任务');
                          }}
                          className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pause size={13} /> 暂停
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCompleteJob(inspectJob)}
                          className="px-3 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 size={13} /> 模拟收敛并导出权重
                        </button>
                      </>
                    )}
                    {inspectJob.status === 'paused' && (
                      <button
                        type="button"
                        onClick={() => {
                          updateTrainingJobStatus(inspectJob.id, 'running');
                          toast.success('已恢复训练任务');
                        }}
                        className="px-3 py-1.5 text-xs bg-blue-600 text-white rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play size={13} /> 继续训练
                      </button>
                    )}
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                {inspectJob.status === 'completed' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const target = inspectJob;
                        setInspectJobId(null);
                        handleEvalTrainingJob(target);
                      }}
                      className="px-3.5 py-1.5 text-xs border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ClipboardCheck size={13} /> 评测微调效果
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(inspectJob.registeredModelId)}
                      onClick={() => {
                        registerTrainedModel(inspectJob.id);
                        toast.success(`模型 ${inspectJob.outputModelId} 已注册为可用模型`);
                      }}
                      className="px-3.5 py-1.5 text-xs border border-blue-200 bg-blue-50 text-blue-700 rounded-lg disabled:opacity-50 cursor-pointer"
                    >
                      {inspectJob.registeredModelId ? '已注册至模型库' : '注册为可用模型'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectJobId(null);
                        onJumpToDeploy(inspectJob.outputModelId, inspectJob.id);
                      }}
                      className="px-4 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Rocket size={13} /> 前往多机部署
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 抽屉：新建训练任务 */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setCreateOpen(false)} />
          <form
            onSubmit={handleCreateSubmit}
            className="relative w-full max-w-[560px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">新建模型训练任务</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    <span className="text-red-500 mr-1">*</span>任务名称
                  </label>
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="例如：客服知识库 Qwen2.5 SFT"
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    <span className="text-red-500 mr-1">*</span>产出模型 ID
                  </label>
                  <input
                    value={form.outputModelId}
                    onChange={(e) => setForm({ ...form, outputModelId: e.target.value })}
                    placeholder="例如：qwen2.5-72b-cs-v2"
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">微调方法</label>
                  <GlassSelect
                    value={form.method}
                    onChange={(e) => setForm({ ...form, method: e.target.value as ModelTrainingJob['method'] })}
                    className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="lora">LoRA 微调</option>
                    <option value="qlora">QLoRA 量化微调</option>
                    <option value="sft_full">全量微调 SFT</option>
                    <option value="dpo">DPO 偏好对齐</option>
                  </GlassSelect>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    底座模型（仅限开源权重）
                  </label>
                  <GroupedModelSelect
                    value={form.baseModelId}
                    onChange={(modelId) => setForm({ ...form, baseModelId: modelId })}
                    models={db.models}
                    channels={db.channels}
                    deployments={db.deployments || []}
                    filterFn={(m) => m.type === '语言模型'}
                    disabledReasonFn={(m) => (!m.isOpenSource ? '闭源模型不可用于私有微调训练' : null)}
                    placeholder="选择开源底座模型..."
                    emptyText="暂无开源语言模型，请在「模型管理 → 模型配置」将模型设为开源"
                  />
                </div>
              </div>
              {openSourceLlms.length === 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  前置依赖提醒：当前「模型配置」中暂无标记为「开源」的语言模型，请先在模型配置中登记或将目标底座标记为开源后再发起私有训练。
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">训练数据集</label>
                  <GlassSelect
                    value={form.datasetId}
                    onChange={(e) => handleDatasetChange(e.target.value)}
                    className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg"
                  >
                    {datasets.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </GlassSelect>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">数据版本快照</label>
                  <input
                    value={form.datasetVersion}
                    onChange={(e) => setForm({ ...form, datasetVersion: e.target.value })}
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-3.5 space-y-3 bg-slate-50/50">
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">调度拓扑</label>
                    <GlassSelect
                      value={form.distributionMode}
                      onChange={(e) => {
                        const mode = e.target.value as 'single_node' | 'multi_node';
                        setForm((prev) => ({
                          ...prev,
                          distributionMode: mode,
                          nodeIds: mode === 'single_node' ? prev.nodeIds.slice(0, 1) : prev.nodeIds,
                        }));
                      }}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded-md"
                    >
                      <option value="multi_node">多机分布式</option>
                      <option value="single_node">单机多卡</option>
                    </GlassSelect>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">并行框架</label>
                    <GlassSelect
                      value={form.distributedFramework}
                      onChange={(e) =>
                        setForm({ ...form, distributedFramework: e.target.value as ModelTrainingJob['distributedFramework'] })
                      }
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded-md"
                    >
                      <option value="DeepSpeed ZeRO-3">DeepSpeed ZeRO-3</option>
                      <option value="Megatron-LM">Megatron-LM</option>
                      <option value="FSDP">FSDP</option>
                      <option value="DDP">DDP</option>
                    </GlassSelect>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">每节点卡数</label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={form.gpusPerNode}
                      onChange={(e) => setForm({ ...form, gpusPerNode: Number(e.target.value) || 1 })}
                      className="w-full h-8 px-2.5 font-mono bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">
                    勾选物理机算力节点（总计 {form.nodeIds.length * form.gpusPerNode} GPU）
                  </label>
                  <div className="space-y-1.5">
                    {nodes.map((n) => (
                      <label
                        key={n.id}
                        className="flex items-center justify-between px-3 py-2 bg-white border border-slate-200 rounded-md cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={form.nodeIds.includes(n.id)}
                            onChange={() => toggleNode(n.id)}
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <span className="font-mono font-medium text-slate-800">{n.name}</span>
                          <span className="text-slate-400 font-mono">{n.host}</span>
                        </div>
                        <span className="text-[11px] text-slate-500">
                          {n.gpuModel} × {n.gpuCount}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">学习率</label>
                  <input
                    type="number"
                    step="0.00001"
                    value={form.learningRate}
                    onChange={(e) => setForm({ ...form, learningRate: Number(e.target.value) })}
                    className="w-full h-8 px-2 font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Batch Size</label>
                  <input
                    type="number"
                    value={form.batchSize}
                    onChange={(e) => setForm({ ...form, batchSize: Number(e.target.value) })}
                    className="w-full h-8 px-2 font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Epochs</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={form.epochs}
                    onChange={(e) => setForm({ ...form, epochs: Number(e.target.value) })}
                    className="w-full h-8 px-2 font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Max SeqLen</label>
                  <input
                    type="number"
                    value={form.maxSeqLen}
                    onChange={(e) => setForm({ ...form, maxSeqLen: Number(e.target.value) })}
                    className="w-full h-8 px-2 font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
              >
                提交训练任务
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="确认删除训练任务"
        description={`确定删除训练任务「${deleteTarget?.name || ''}」吗？`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          if (deleteTarget) {
            deleteTrainingJob(deleteTarget.id);
            toast.success('训练任务已删除');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
