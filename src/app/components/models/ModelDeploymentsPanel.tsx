import React, { useEffect, useState } from 'react';
import { Plus, Play, Square, Link2, Terminal, Trash2, X, Copy, Send } from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../../store/platformStore';
import type { ModelDeployment } from '../../types/platform';
import { invokeModelDeployment } from '../../services/dataAdapter';
import { ConfirmModal } from '../platform/ConfirmModal';

const STATUS_META: Record<ModelDeployment['status'], { label: string; cls: string }> = {
  running: { label: '服务运行中', cls: 'bg-emerald-50 text-emerald-700' },
  deploying: { label: '部署拉起中', cls: 'bg-blue-50 text-blue-700' },
  degraded: { label: '降级运行', cls: 'bg-amber-50 text-amber-700' },
  stopped: { label: '已停止', cls: 'bg-slate-100 text-slate-500' },
};

interface Props {
  prefillModelId?: string | null;
  prefillJobId?: string | null;
  onClearPrefill?: () => void;
}

export function ModelDeploymentsPanel({ prefillModelId, prefillJobId, onClearPrefill }: Props) {
  const {
    db,
    runtimeMode,
    upsertDeployment,
    updateDeploymentStatus,
    mountDeploymentToChannel,
    deleteDeployment,
    refreshFromServer,
  } = usePlatform();

  const deployments = db.deployments || [];
  const nodes = db.computeNodes || [];

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ModelDeployment | null>(null);
  const [testTarget, setTestTarget] = useState<ModelDeployment | null>(null);
  const [testPrompt, setTestPrompt] = useState('请用 3 条要点总结降噪蓝牙耳机的核心卖点，并给出行动号召。');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    output?: string;
    error?: string;
    task_id?: string;
    request_id?: string;
    ttft_ms?: number;
    latency_ms?: number;
    usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
    guardrail_status?: string;
  } | null>(null);

  const [form, setForm] = useState({
    name: '',
    modelId: db.models[0]?.id || 'qwen2.5-72b-aibase-sft',
    sourceTrainingJobId: '',
    engine: 'vLLM' as ModelDeployment['engine'],
    topology: 'multi_node' as 'single_node' | 'multi_node',
    headNodeId: nodes[0]?.id || '',
    workerNodeIds: nodes[1] ? [nodes[1].id] : ([] as string[]),
    tensorParallel: 4,
    pipelineParallel: 2,
    replicas: 1,
    quantization: 'FP8' as ModelDeployment['quantization'],
    maxModelLen: 32768,
    gpuMemoryUtil: 0.9,
    listenPort: 8000,
    gatewayModelAlias: '',
  });

  useEffect(() => {
    if (prefillModelId) {
      setForm((prev) => ({
        ...prev,
        name: `${prefillModelId} 多机推理服务`,
        modelId: prefillModelId,
        gatewayModelAlias: prefillModelId,
        sourceTrainingJobId: prefillJobId || '',
      }));
      setDrawerOpen(true);
      onClearPrefill?.();
    }
  }, [prefillModelId, prefillJobId, onClearPrefill]);

  const toggleWorker = (id: string) => {
    setForm((prev) => ({
      ...prev,
      workerNodeIds: prev.workerNodeIds.includes(id)
        ? prev.workerNodeIds.filter((x) => x !== id)
        : [...prev.workerNodeIds, id],
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.modelId.trim()) {
      toast.error('请填写部署服务名称与模型 ID');
      return;
    }
    const headNode = nodes.find((n) => n.id === form.headNodeId);
    if (!headNode) {
      toast.error('请选择 Head 物理机节点');
      return;
    }
    if (form.topology === 'multi_node' && form.workerNodeIds.length === 0) {
      toast.error('多机并行部署至少需要选择 1 台 Worker 物理机节点');
      return;
    }

    const endpoint = `http://${headNode.host}:${form.listenPort}/v1`;
    upsertDeployment({
      name: form.name.trim(),
      modelId: form.modelId.trim(),
      sourceTrainingJobId: form.sourceTrainingJobId || undefined,
      engine: form.engine,
      topology: form.topology,
      headNodeId: form.headNodeId,
      workerNodeIds: form.topology === 'multi_node' ? form.workerNodeIds : [],
      tensorParallel: form.tensorParallel,
      pipelineParallel: form.topology === 'multi_node' ? Math.max(2, form.pipelineParallel) : 1,
      replicas: form.replicas,
      quantization: form.quantization,
      maxModelLen: form.maxModelLen,
      gpuMemoryUtil: form.gpuMemoryUtil,
      listenPort: form.listenPort,
      internalEndpoint: endpoint,
      gatewayModelAlias: form.gatewayModelAlias.trim() || form.modelId.trim(),
      status: 'running',
      qps: 18.5,
      avgTtftMs: form.topology === 'multi_node' ? 165 : 85,
      avgTps: 74.2,
      activeRequests: 4,
    });
    setDrawerOpen(false);
    toast.success('模型推理服务已部署上线');
  };

  const handleCopyCurl = (dep: ModelDeployment) => {
    const bizToken = db.businessLines.find((b) => b.enableApi)?.apiToken || '<YOUR_API_TOKEN>';
    const origin = window.location.origin;
    const cmd = `curl -X POST "${origin}/v1/chat/completions" \\\n  -H "Authorization: Bearer ${bizToken}" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify({
      model: dep.gatewayModelAlias || dep.modelId,
      messages: [{ role: 'user', content: '你好，请做一次健康推理自检' }],
      temperature: 0.7,
    })}'`;
    void navigator.clipboard.writeText(cmd);
    toast.success('已复制统一网关 cURL 调用命令');
  };

  const handleRunInvokeTest = async () => {
    if (!testTarget || !testPrompt.trim()) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await invokeModelDeployment(runtimeMode, testTarget.id, {
        prompt: testPrompt.trim(),
        temperature: 0.7,
        max_tokens: 1024,
      });
      setTestResult(res);
      if (runtimeMode === 'fullstack') {
        await refreshFromServer();
      }
      if (res.ok) {
        toast.success(`推理成功（${res.latency_ms}ms），已写入任务中心`);
      } else {
        toast.error(res.error || '推理触发拦截或失败');
      }
    } catch {
      toast.error('调用推理服务失败');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-5 text-xs text-slate-600">
          <span>
            部署服务 <strong className="text-slate-900 tabular-nums">{deployments.length}</strong>
          </span>
          <span>
            运行中 <strong className="text-emerald-600 tabular-nums">{deployments.filter((d) => d.status === 'running').length}</strong>
          </span>
          <span>
            多机并行 <strong className="text-blue-600 tabular-nums">{deployments.filter((d) => d.topology === 'multi_node').length}</strong>
          </span>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus size={14} /> 新建模型部署
        </button>
      </div>

      <div className="flex-1 overflow-auto">
        <table className="w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 sticky top-0 z-10">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-slate-500 whitespace-nowrap">服务名称 / 网关模型名</th>
              <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">引擎与并行拓扑</th>
              <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">物理机分布</th>
              <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">内网端点</th>
              <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">实时性能</th>
              <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">状态</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500 whitespace-nowrap">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {deployments.map((dep) => {
              const head = nodes.find((n) => n.id === dep.headNodeId);
              const workers = dep.workerNodeIds
                .map((id) => nodes.find((n) => n.id === id)?.name || id)
                .join(', ');
              return (
                <tr key={dep.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 min-w-[165px] max-w-[210px]">
                    <div className="font-medium text-slate-900 truncate" title={dep.name}>{dep.name}</div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5 truncate" title={dep.gatewayModelAlias}>{dep.gatewayModelAlias}</div>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <div className="text-slate-800">
                      {dep.engine} · {dep.quantization}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                      {dep.topology === 'multi_node' ? '多机' : '单机'} · TP={dep.tensorParallel} PP={dep.pipelineParallel} · {dep.replicas}副本
                    </div>
                  </td>
                  <td className="px-3 py-3 max-w-[175px]">
                    <div className="font-mono text-[11px] text-slate-800 truncate" title={head?.name || dep.headNodeId}>
                      Head: {head?.name || dep.headNodeId}
                    </div>
                    {dep.workerNodeIds.length > 0 && (
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5 truncate" title={workers}>
                        Worker: {workers}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 font-mono text-[11px] text-slate-600 max-w-[170px] truncate" title={dep.internalEndpoint}>
                    {dep.internalEndpoint}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                    <div className="text-slate-800">
                      {dep.qps} QPS · TTFT {dep.avgTtftMs}ms
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {dep.avgTps} tok/s · 活跃 {dep.activeRequests}
                    </div>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_META[dep.status].cls}`}>
                      {STATUS_META[dep.status].label}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setTestTarget(dep);
                          setTestResult(null);
                        }}
                        className="text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Terminal size={13} /> 推理实测
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyCurl(dep)}
                        className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy size={13} /> cURL
                      </button>
                      {!dep.mountedChannelId && (
                        <button
                          type="button"
                          onClick={() => {
                            mountDeploymentToChannel(dep.id);
                            toast.success('已挂载至供应商渠道，可被应用与网关直接路由调用');
                          }}
                          className="text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Link2 size={13} /> 挂载渠道
                        </button>
                      )}
                      {dep.status === 'running' ? (
                        <button
                          type="button"
                          onClick={() => {
                            updateDeploymentStatus(dep.id, 'stopped');
                            toast.info(`部署「${dep.name}」已停止`);
                          }}
                          className="text-amber-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Square size={12} /> 停止
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            updateDeploymentStatus(dep.id, 'running');
                            toast.success(`部署「${dep.name}」已启动`);
                          }}
                          className="text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Play size={12} /> 启动
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(dep)}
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

      {/* 抽屉：新建单机/多机部署 */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setDrawerOpen(false)} />
          <form
            onSubmit={handleSave}
            className="relative w-full max-w-[560px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">新建模型推理部署</h3>
              <button type="button" onClick={() => setDrawerOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    <span className="text-red-500 mr-1">*</span>部署服务名称
                  </label>
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="例如：Qwen2.5-72B 多机推理集群"
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">对外网关模型标识</label>
                  <input
                    value={form.gatewayModelAlias}
                    onChange={(e) => setForm({ ...form, gatewayModelAlias: e.target.value })}
                    placeholder="留空则默认沿用模型 ID"
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">部署模型</label>
                  <select
                    value={form.modelId}
                    onChange={(e) => setForm({ ...form, modelId: e.target.value })}
                    className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg font-mono"
                  >
                    {db.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">推理引擎</label>
                  <select
                    value={form.engine}
                    onChange={(e) => setForm({ ...form, engine: e.target.value as ModelDeployment['engine'] })}
                    className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="vLLM">vLLM</option>
                    <option value="SGLang">SGLang</option>
                    <option value="TensorRT-LLM">TensorRT-LLM</option>
                    <option value="TGI">TGI</option>
                  </select>
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-3.5 space-y-3 bg-slate-50/50">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">部署拓扑</label>
                    <select
                      value={form.topology}
                      onChange={(e) => setForm({ ...form, topology: e.target.value as 'single_node' | 'multi_node' })}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded-md"
                    >
                      <option value="multi_node">多机分布式并行</option>
                      <option value="single_node">单机部署</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Head 主节点</label>
                    <select
                      value={form.headNodeId}
                      onChange={(e) => setForm({ ...form, headNodeId: e.target.value })}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded-md font-mono"
                    >
                      {nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.name} ({n.host})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {form.topology === 'multi_node' && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1.5">Worker 从节点（多选）</label>
                    <div className="space-y-1.5">
                      {nodes
                        .filter((n) => n.id !== form.headNodeId)
                        .map((n) => (
                          <label
                            key={n.id}
                            className="flex items-center justify-between px-3 py-1.5 bg-white border border-slate-200 rounded-md cursor-pointer"
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={form.workerNodeIds.includes(n.id)}
                                onChange={() => toggleWorker(n.id)}
                                className="rounded border-slate-300 text-blue-600"
                              />
                              <span className="font-mono text-slate-800">{n.name}</span>
                              <span className="font-mono text-slate-400">{n.host}</span>
                            </div>
                            <span className="text-[11px] text-slate-500">
                              {n.gpuModel} × {n.gpuCount}
                            </span>
                          </label>
                        ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-4 gap-2.5">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">张量并行 TP</label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={form.tensorParallel}
                      onChange={(e) => setForm({ ...form, tensorParallel: Number(e.target.value) || 1 })}
                      className="w-full h-8 px-2 font-mono bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">流水并行 PP</label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      disabled={form.topology === 'single_node'}
                      value={form.topology === 'single_node' ? 1 : form.pipelineParallel}
                      onChange={(e) => setForm({ ...form, pipelineParallel: Number(e.target.value) || 1 })}
                      className="w-full h-8 px-2 font-mono bg-white border border-slate-200 rounded-md disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">副本数</label>
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={form.replicas}
                      onChange={(e) => setForm({ ...form, replicas: Number(e.target.value) || 1 })}
                      className="w-full h-8 px-2 font-mono bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">量化精度</label>
                    <select
                      value={form.quantization}
                      onChange={(e) => setForm({ ...form, quantization: e.target.value as ModelDeployment['quantization'] })}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded-md"
                    >
                      <option value="BF16">BF16</option>
                      <option value="FP16">FP16</option>
                      <option value="FP8">FP8</option>
                      <option value="AWQ-INT4">AWQ-INT4</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">最大上下文长度</label>
                  <input
                    type="number"
                    value={form.maxModelLen}
                    onChange={(e) => setForm({ ...form, maxModelLen: Number(e.target.value) || 8192 })}
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">显存占用上限</label>
                  <input
                    type="number"
                    step="0.05"
                    min={0.3}
                    max={0.98}
                    value={form.gpuMemoryUtil}
                    onChange={(e) => setForm({ ...form, gpuMemoryUtil: Number(e.target.value) || 0.9 })}
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">服务监听端口</label>
                  <input
                    type="number"
                    value={form.listenPort}
                    onChange={(e) => setForm({ ...form, listenPort: Number(e.target.value) || 8000 })}
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
              >
                部署上线
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 弹窗：在线推理实测 */}
      {testTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">在线推理实测 · {testTarget.name}</h3>
                <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                  POST /api/deployments/{testTarget.id}/invoke · {testTarget.engine} · {testTarget.gatewayModelAlias}
                </div>
              </div>
              <button type="button" onClick={() => setTestTarget(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1.5">输入 Prompt 实测报文</label>
                <textarea
                  rows={3}
                  value={testPrompt}
                  onChange={(e) => setTestPrompt(e.target.value)}
                  className="w-full p-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              {testResult && (
                <div
                  className={`rounded-lg border p-3.5 space-y-2 ${
                    testResult.ok ? 'bg-slate-50 border-slate-200' : 'bg-red-50 border-red-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`font-semibold ${testResult.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                      {testResult.ok ? 'HTTP 200 · 推理成功' : '推理被拦截或失败'}
                    </span>
                    {testResult.ok && (
                      <div className="flex items-center gap-3 font-mono text-[11px] text-slate-600 tabular-nums">
                        <span>TTFT {testResult.ttft_ms}ms</span>
                        <span>总耗时 {testResult.latency_ms}ms</span>
                        {testResult.usage && <span>Tokens {testResult.usage.total_tokens}</span>}
                        {testResult.task_id && <span>任务 {testResult.task_id}</span>}
                      </div>
                    )}
                  </div>
                  <pre className="whitespace-pre-wrap text-xs text-slate-800 bg-white border border-slate-200 rounded p-3 max-h-56 overflow-y-auto">
                    {testResult.ok ? testResult.output : testResult.error}
                  </pre>
                </div>
              )}
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTestTarget(null)}
                className="px-4 py-1.5 text-xs border border-slate-200 bg-white rounded-lg text-slate-700 cursor-pointer"
              >
                关闭
              </button>
              <button
                type="button"
                disabled={testing || !testPrompt.trim()}
                onClick={handleRunInvokeTest}
                className="px-4 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Send size={13} /> {testing ? '推理执行中...' : '发送实测请求'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="确认删除模型部署"
        description={`确定移除部署服务「${deleteTarget?.name || ''}」吗？`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          if (deleteTarget) {
            deleteDeployment(deleteTarget.id);
            toast.success('模型部署已删除');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
