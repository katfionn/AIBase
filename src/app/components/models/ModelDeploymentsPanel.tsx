import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Play,
  Square,
  Link2,
  Terminal,
  Trash2,
  X,
  Copy,
  Send,
  RotateCw,
  Activity,
  CheckCircle2,
  AlertTriangle,
  HardDrive,
  FileCode2,
  Server,
  Rocket,
  Layers,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../../store/platformStore';
import type {
  DeployRuntimeMode,
  ModelDeployment,
  ModelSourceType,
} from '../../types/platform';
import {
  deployModelToLinuxNode,
  invokeModelDeployment,
  runDeploymentAction,
} from '../../services/dataAdapter';
import {
  buildLinuxDeploymentScript,
  estimateModelResources,
  inferModelParamBillions,
  validateDeploymentPreflight,
} from '../../utils/deploymentPlanner';
import { ConfirmModal } from '../platform/ConfirmModal';
import { GroupedModelSelect } from './GroupedModelSelect';
import { normalizeModelConfig } from '../../utils/modelConfigRegistry';
import { GlassSelect } from '../obsidian/GlassSelect';

const STATUS_META: Record<ModelDeployment['status'], { label: string; cls: string }> = {
  running: { label: '服务运行中', cls: 'bg-[#ECFDF5] text-[#059669]' },
  deploying: { label: '部署拉起中', cls: 'bg-[#EFF6FF] text-[#2563EB]' },
  degraded: { label: '降级运行', cls: 'bg-[#FFFBEB] text-[#B45309]' },
  failed: { label: '部署失败', cls: 'bg-[#FEF2F2] text-[#DC2626]' },
  stopped: { label: '已停止', cls: 'bg-slate-100 text-slate-600' },
};

const SOURCE_OPTIONS: { id: ModelSourceType; label: string; placeholder: string }[] = [
  { id: 'modelscope', label: 'ModelScope 魔搭', placeholder: 'Qwen/Qwen2.5-7B-Instruct' },
  { id: 'hf_mirror', label: 'HF-Mirror 镜像', placeholder: 'Qwen/Qwen2.5-14B-Instruct' },
  { id: 'huggingface', label: 'HuggingFace 官方', placeholder: 'meta-llama/Llama-3.1-8B-Instruct' },
  { id: 'local_path', label: '服务器本地路径', placeholder: '/data/models/Qwen2.5-7B-Instruct' },
  { id: 'training_checkpoint', label: '训练产出权重', placeholder: '/data/checkpoints/qwen2.5-sft' },
];

export interface DeploymentPrefill {
  nodeId?: string;
  localModelPath?: string;
  modelName?: string;
  modelId?: string;
  jobId?: string;
}

interface Props {
  prefill?: DeploymentPrefill | null;
  onConsumePrefill?: () => void;
  onGoToNodes?: () => void;
}

interface WizardFormState {
  name: string;
  modelId: string;
  gatewayModelAlias: string;
  sourceTrainingJobId: string;
  modelSource: ModelSourceType;
  modelSourceRepo: string;
  modelParamBillions: number;
  engine: ModelDeployment['engine'];
  deployMode: DeployRuntimeMode;
  topology: 'single_node' | 'multi_node';
  headNodeId: string;
  workerNodeIds: string[];
  gpuIndices: number[];
  tensorParallel: number;
  pipelineParallel: number;
  replicas: number;
  quantization: ModelDeployment['quantization'];
  maxModelLen: number;
  gpuMemoryUtil: number;
  listenPort: number;
  autoMountGateway: boolean;
  hfToken: string;
  serviceApiKey: string;
}

export function ModelDeploymentsPanel({ prefill, onConsumePrefill, onGoToNodes }: Props) {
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
  const completedTrainJobs = useMemo(
    () => (db.trainingJobs || []).filter((j) => j.status === 'completed'),
    [db.trainingJobs]
  );

  const [statusFilter, setStatusFilter] = useState<'' | ModelDeployment['status']>('');
  const [searchText, setSearchText] = useState('');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ModelDeployment | null>(null);

  // 6 阶段部署流水线与 Day-2 运维抽屉
  const [detailDepId, setDetailDepId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'pipeline' | 'logs'>('pipeline');
  const [refreshingLogs, setRefreshingLogs] = useState(false);

  // 在线推理实测弹窗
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

  const pickDefaultPort = (nodeId: string) => {
    const used = new Set(
      deployments
        .filter((d) => d.headNodeId === nodeId && (d.status === 'running' || d.status === 'deploying'))
        .map((d) => d.listenPort)
    );
    let port = 8000;
    while (used.has(port) && port < 8999) port += 1;
    return port;
  };

  const pickSmartGpus = (
    node: (typeof nodes)[number] | undefined,
    paramB: number,
    quantization: ModelDeployment['quantization']
  ) => {
    if (!node) return [0];
    const perCardGb = Math.max(8, Math.round(node.vramTotalGb / Math.max(1, node.gpuCount)));
    const est = estimateModelResources({
      paramBillions: paramB,
      quantization,
      maxModelLen: 16384,
      tensorParallel: 1,
      pipelineParallel: 1,
      gpuMemoryUtil: 0.88,
    });
    const neededRaw = Math.max(1, Math.ceil(est.totalVramGb / perCardGb));
    // 对齐常见张量并行度 (1, 2, 4, 8)
    const allowedTp = [1, 2, 4, 8].find((n) => n >= neededRaw && n <= node.gpuCount) || Math.min(node.gpuCount, neededRaw);
    const sortedIndices =
      node.gpuCards && node.gpuCards.length > 0
        ? [...node.gpuCards]
            .sort((a, b) => a.utilPct - b.utilPct || a.vramUsedGb - b.vramUsedGb)
            .map((c) => c.index)
        : Array.from({ length: Math.max(1, node.gpuCount) }, (_, i) => i);
    return sortedIndices.slice(0, Math.max(1, allowedTp)).sort((a, b) => a - b);
  };

  const makeDefaultForm = (override?: Partial<WizardFormState>): WizardFormState => {
    const readyNode = nodes.find((n) => n.status === 'online' || n.status === 'busy') || nodes[0];
    const headId = override?.headNodeId || readyNode?.id || '';
    const head = nodes.find((n) => n.id === headId);
    const defaultPort = pickDefaultPort(headId);
    const defaultMode: DeployRuntimeMode =
      head?.envChecks && !head.envChecks.nvidiaContainerRuntimeOk ? 'baremetal_systemd' : 'docker_gpu';
    const paramB = override?.modelParamBillions ?? 7;
    const quant = override?.quantization ?? 'FP8';
    const smartGpus = override?.gpuIndices ?? pickSmartGpus(head, paramB, quant);

    return {
      name: '',
      modelId: 'Qwen/Qwen2.5-7B-Instruct',
      gatewayModelAlias: 'qwen2.5-7b-instruct',
      sourceTrainingJobId: '',
      modelSource: 'modelscope',
      modelSourceRepo: 'Qwen/Qwen2.5-7B-Instruct',
      modelParamBillions: paramB,
      engine: 'vLLM',
      deployMode: defaultMode,
      topology: 'single_node',
      headNodeId: headId,
      workerNodeIds: [],
      gpuIndices: smartGpus,
      tensorParallel: smartGpus.length,
      pipelineParallel: 1,
      replicas: 1,
      quantization: quant,
      maxModelLen: 16384,
      gpuMemoryUtil: 0.88,
      listenPort: defaultPort,
      autoMountGateway: true,
      hfToken: '',
      serviceApiKey: '',
      ...override,
    };
  };

  const [form, setForm] = useState<WizardFormState>(() => makeDefaultForm());

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deleteTarget) setDeleteTarget(null);
      else if (testTarget) setTestTarget(null);
      else if (detailDepId) setDetailDepId(null);
      else if (wizardOpen && !deploying) setWizardOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteTarget, testTarget, detailDepId, wizardOpen, deploying]);

  useEffect(() => {
    if (!prefill) return;
    const targetNodeId = prefill.nodeId || nodes.find((n) => n.status === 'online' || n.status === 'busy')?.id || nodes[0]?.id || '';
    const repo = prefill.localModelPath || prefill.modelId || 'Qwen/Qwen2.5-7B-Instruct';
    const isLocal = Boolean(prefill.localModelPath);
    const isTrain = Boolean(prefill.jobId);
    const aliasBase = (prefill.modelName || prefill.modelId || repo.split('/').pop() || 'custom-model')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-');
    const inferredB = inferModelParamBillions(repo);

    setForm(
      makeDefaultForm({
        name: `${prefill.modelName || aliasBase} 推理服务`,
        modelId: aliasBase,
        gatewayModelAlias: aliasBase,
        sourceTrainingJobId: prefill.jobId || '',
        modelSource: isLocal ? 'local_path' : isTrain ? 'training_checkpoint' : 'modelscope',
        modelSourceRepo: isTrain && !isLocal ? `/data/checkpoints/${prefill.modelId || aliasBase}` : repo,
        modelParamBillions: inferredB,
        headNodeId: targetNodeId,
      })
    );
    setWizardOpen(true);
    onConsumePrefill?.();
  }, [prefill]);

  const detailDep = useMemo(
    () => (detailDepId ? deployments.find((d) => d.id === detailDepId) || null : null),
    [deployments, detailDepId]
  );

  const selectedHeadNode = useMemo(
    () => nodes.find((n) => n.id === form.headNodeId),
    [nodes, form.headNodeId]
  );

  const selectedWorkerNodes = useMemo(
    () =>
      form.topology === 'multi_node'
        ? nodes.filter((n) => form.workerNodeIds.includes(n.id) && n.id !== form.headNodeId)
        : [],
    [nodes, form.topology, form.workerNodeIds, form.headNodeId]
  );

  const preflight = useMemo(
    () =>
      validateDeploymentPreflight({
        deployment: {
          id: 'preview_new',
          engine: form.engine,
          deployMode: form.deployMode,
          modelSource: form.modelSource,
          modelSourceRepo: form.modelSourceRepo,
          modelParamBillions: form.modelParamBillions,
          topology: form.topology,
          headNodeId: form.headNodeId,
          workerNodeIds: form.topology === 'multi_node' ? form.workerNodeIds : [],
          tensorParallel: form.tensorParallel,
          pipelineParallel: form.topology === 'multi_node' ? Math.max(2, form.pipelineParallel) : 1,
          quantization: form.quantization,
          maxModelLen: form.maxModelLen,
          gpuMemoryUtil: form.gpuMemoryUtil,
          listenPort: form.listenPort,
          gpuIndices: form.gpuIndices,
          gatewayModelAlias: form.gatewayModelAlias || form.modelId,
          modelId: form.modelId || form.gatewayModelAlias,
        },
        headNode: selectedHeadNode,
        workerNodes: selectedWorkerNodes,
        existingDeployments: deployments,
      }),
    [form, selectedHeadNode, selectedWorkerNodes, deployments]
  );

  const scriptPreview = useMemo(
    () =>
      buildLinuxDeploymentScript({
        deploymentId: 'preview',
        engine: form.engine,
        deployMode: form.deployMode,
        modelSource: form.modelSource,
        modelSourceRepo: form.modelSourceRepo || form.modelId || 'Qwen/Qwen2.5-7B-Instruct',
        gatewayModelAlias: form.gatewayModelAlias || form.modelId || 'custom-model',
        quantization: form.quantization,
        tensorParallel: form.tensorParallel,
        pipelineParallel: form.topology === 'multi_node' ? Math.max(2, form.pipelineParallel) : 1,
        maxModelLen: form.maxModelLen,
        gpuMemoryUtil: form.gpuMemoryUtil,
        listenPort: form.listenPort,
        gpuIndices: form.gpuIndices.length > 0 ? form.gpuIndices : [0],
        modelCacheDir: selectedHeadNode?.modelCacheDir || '/data/models',
        headHost: selectedHeadNode?.host || '127.0.0.1',
        workerHosts: selectedWorkerNodes.map((w) => w.host),
        hasHfToken: Boolean(form.hfToken.trim()),
        serviceApiKeyPlaceholder: form.serviceApiKey.trim() ? '<SERVER_MANAGED_KEY>' : 'aibase-local-key',
      }),
    [form, selectedHeadNode, selectedWorkerNodes]
  );

  const filteredDeployments = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return deployments.filter((d) => {
      if (statusFilter && d.status !== statusFilter) return false;
      if (
        q &&
        !d.name.toLowerCase().includes(q) &&
        !d.gatewayModelAlias.toLowerCase().includes(q) &&
        !d.internalEndpoint.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [deployments, statusFilter, searchText]);

  const summary = useMemo(() => {
    const running = deployments.filter((d) => d.status === 'running').length;
    const multiNode = deployments.filter((d) => d.topology === 'multi_node').length;
    const mounted = deployments.filter((d) => Boolean(d.mountedChannelId)).length;
    const readyNodes = nodes.filter((n) => n.status === 'online' || n.status === 'busy').length;
    return { total: deployments.length, running, multiNode, mounted, readyNodes };
  }, [deployments, nodes]);

  const handleOpenWizard = () => {
    setForm(makeDefaultForm());
    setWizardOpen(true);
  };

  const handleHeadNodeChange = (nodeId: string) => {
    const node = nodes.find((n) => n.id === nodeId);
    const nextPort = pickDefaultPort(nodeId);
    const nextMode: DeployRuntimeMode =
      node?.envChecks && !node.envChecks.nvidiaContainerRuntimeOk ? 'baremetal_systemd' : form.deployMode;
    setForm((prev) => ({
      ...prev,
      headNodeId: nodeId,
      workerNodeIds: prev.workerNodeIds.filter((id) => id !== nodeId),
      gpuIndices: [0],
      tensorParallel: 1,
      listenPort: nextPort,
      deployMode: nextMode,
    }));
  };

  const toggleGpuIndex = (idx: number) => {
    setForm((prev) => {
      const exists = prev.gpuIndices.includes(idx);
      const next = exists
        ? prev.gpuIndices.filter((i) => i !== idx)
        : [...prev.gpuIndices, idx].sort((a, b) => a - b);
      if (next.length === 0) return prev;
      return {
        ...prev,
        gpuIndices: next,
        tensorParallel: next.length,
      };
    });
  };

  const toggleWorker = (id: string) => {
    setForm((prev) => {
      const next = prev.workerNodeIds.includes(id)
        ? prev.workerNodeIds.filter((x) => x !== id)
        : [...prev.workerNodeIds, id];
      return {
        ...prev,
        workerNodeIds: next,
        pipelineParallel: Math.max(2, next.length + 1),
      };
    });
  };

  const handlePickCachedWeight = (name: string, path: string) => {
    const alias = name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
    const paramB = inferModelParamBillions(name);
    setForm((prev) => ({
      ...prev,
      name: prev.name || `${name} 推理服务`,
      modelSource: 'local_path',
      modelSourceRepo: path,
      modelId: alias,
      gatewayModelAlias: alias,
      modelParamBillions: paramB,
    }));
    toast.success(`已选用本机缓存权重：${name}`);
  };

  const matchedClosedSourceModel = useMemo(() => {
    const candidates = [form.gatewayModelAlias.trim(), form.modelId.trim()]
      .filter(Boolean)
      .map((s) => s.toLowerCase());
    if (candidates.length === 0) return null;
    const hit = db.models.find((m) => candidates.includes(m.id.toLowerCase()));
    if (!hit) return null;
    const norm = normalizeModelConfig(hit);
    return norm.isOpenSource ? null : norm;
  }, [db.models, form.gatewayModelAlias, form.modelId]);

  const handleDeploySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('请填写部署服务名称');
      return;
    }
    if (matchedClosedSourceModel) {
      toast.error(
        `模型「${matchedClosedSourceModel.id}」在模型配置中标记为闭源模型，不可私有化部署；请选用开源模型或先在模型配置中核实开源属性`
      );
      return;
    }
    if (!preflight.passed) {
      toast.error(`前置体检存在 ${preflight.blockers.length} 项阻断问题，请先修复后再部署`);
      return;
    }
    if (!selectedHeadNode) {
      toast.error('请选择目标 Linux 算力节点');
      return;
    }

    setDeploying(true);
    try {
      const depId = `dep_${Date.now().toString().slice(-6)}`;
      const alias = (form.gatewayModelAlias.trim() || form.modelId.trim() || 'custom-model').trim();
      const endpoint =
        form.engine === 'Ollama'
          ? `http://${selectedHeadNode.host}:${form.listenPort}/v1`
          : `http://${selectedHeadNode.host}:${form.listenPort}/v1`;

      const depPayload: Omit<ModelDeployment, 'createdAt' | 'updatedAt'> & { id: string } = {
        id: depId,
        name: form.name.trim(),
        modelId: alias,
        sourceTrainingJobId: form.sourceTrainingJobId || undefined,
        engine: form.engine,
        deployMode: form.deployMode,
        modelSource: form.modelSource,
        modelSourceRepo: form.modelSourceRepo.trim(),
        modelParamBillions: form.modelParamBillions,
        estimatedVramGb: preflight.estimate.totalVramGb,
        estimatedDiskGb: preflight.estimate.requiredDiskGb,
        topology: form.topology,
        headNodeId: form.headNodeId,
        workerNodeIds: form.topology === 'multi_node' ? form.workerNodeIds : [],
        gpuIndices: form.gpuIndices,
        tensorParallel: form.tensorParallel,
        pipelineParallel: form.topology === 'multi_node' ? Math.max(2, form.pipelineParallel) : 1,
        replicas: form.replicas,
        quantization: form.quantization,
        maxModelLen: form.maxModelLen,
        gpuMemoryUtil: form.gpuMemoryUtil,
        listenPort: form.listenPort,
        internalEndpoint: endpoint,
        gatewayModelAlias: alias,
        autoMountGateway: form.autoMountGateway,
        status: 'deploying',
        qps: 0,
        avgTtftMs: 0,
        avgTps: 0,
        activeRequests: 0,
      };

      if (runtimeMode === 'production') {
        const res = await deployModelToLinuxNode(runtimeMode, depId, {
          deployment: depPayload,
          hfToken: form.hfToken.trim() || undefined,
          serviceApiKey: form.serviceApiKey.trim() || undefined,
        });
        await refreshFromServer();
        setWizardOpen(false);
        setDetailDepId(depId);
        setDetailTab('pipeline');
        if (res.ok) {
          toast.success('6 阶段部署流水线执行完成，推理服务已上线');
        } else {
          toast.error(res.error || '部署过程中出现异常，请在流水线抽屉查看详细报错');
        }
      } else {
        upsertDeployment({
          ...depPayload,
          status: 'running',
          qps: 14.2,
          avgTtftMs: 88,
          avgTps: 76.5,
          generatedCommand: scriptPreview.fullScript,
          deployStages: [
            {
              key: 'preflight',
              title: '环境与端口前置体检',
              status: 'success',
              durationMs: 280,
              output: `显存预估 ${preflight.estimate.totalVramGb}GB，端口 ${form.listenPort} 可用`,
            },
            {
              key: 'launch',
              title: `启动 ${form.engine} 推理服务`,
              status: 'success',
              durationMs: 650,
              command: scriptPreview.launchCmd,
              output: '离线模式下已登记部署配置',
            },
          ],
          runtimeLogs: ['[INFO] 推理服务已登记（全栈模式下将通过 SSH 下发至真实 Linux 节点）'],
        });
        if (form.autoMountGateway) {
          setTimeout(() => mountDeploymentToChannel(depId), 50);
        }
        setWizardOpen(false);
        setDetailDepId(depId);
        setDetailTab('pipeline');
        toast.success('模型推理服务已上线');
      }
    } catch {
      toast.error('部署请求执行失败');
    } finally {
      setDeploying(false);
    }
  };

  const handleLifecycleAction = async (
    dep: ModelDeployment,
    action: 'start' | 'stop' | 'restart' | 'health' | 'logs' | 'undeploy'
  ) => {
    const busyKey = `${dep.id}:${action}`;
    setActionBusyKey(busyKey);
    if (action === 'logs') setRefreshingLogs(true);
    try {
      if (runtimeMode === 'production') {
        const res = await runDeploymentAction(runtimeMode, dep.id, action);
        await refreshFromServer();
        if (action === 'undeploy' && detailDepId === dep.id) {
          setDetailDepId(null);
        }
        if (res.ok) {
          toast.success(res.message);
        } else {
          toast.error(res.message || '运维操作失败');
        }
      } else {
        if (action === 'stop') updateDeploymentStatus(dep.id, 'stopped');
        if (action === 'start' || action === 'restart') updateDeploymentStatus(dep.id, 'running');
        if (action === 'undeploy') {
          deleteDeployment(dep.id);
          if (detailDepId === dep.id) setDetailDepId(null);
        }
        toast.success(`已完成操作：${action}`);
      }
    } catch {
      toast.error('执行运维指令失败');
    } finally {
      setActionBusyKey(null);
      if (action === 'logs') setRefreshingLogs(false);
    }
  };

  const handleRetryDeploy = async (dep: ModelDeployment) => {
    if (runtimeMode !== 'production') {
      updateDeploymentStatus(dep.id, 'running');
      toast.success('已重新启动服务');
      return;
    }
    setActionBusyKey(`${dep.id}:retry`);
    try {
      const res = await deployModelToLinuxNode(runtimeMode, dep.id, {
        deployment: { ...dep, status: 'deploying' },
      });
      await refreshFromServer();
      if (res.ok) {
        toast.success('重新部署成功，服务已上线');
      } else {
        toast.error(res.error || '重新部署仍存在异常，请查看阶段日志');
      }
    } finally {
      setActionBusyKey(null);
    }
  };

  const buildClientSnippets = (dep: ModelDeployment) => {
    const bizToken = db.businessLines.find((b) => b.enableApi)?.apiToken || '<YOUR_API_TOKEN>';
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    const modelName = dep.gatewayModelAlias || dep.modelId;
    const curl = `curl -X POST "${origin}/v1/chat/completions" \\\n  -H "Authorization: Bearer ${bizToken}" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify({
      model: modelName,
      messages: [{ role: 'user', content: '你好，请做一次健康推理自检' }],
      temperature: 0.7,
    })}'`;
    const python = `from openai import OpenAI\n\nclient = OpenAI(\n    base_url="${origin}/v1",\n    api_key="${bizToken}",\n)\nresp = client.chat.completions.create(\n    model="${modelName}",\n    messages=[{"role": "user", "content": "你好"}],\n)\nprint(resp.choices[0].message.content)`;
    return { curl, python };
  };

  const handleCopyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text);
    toast.success(`已复制${label}`);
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
      if (runtimeMode === 'production') {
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

  const availableGpuCards = useMemo(() => {
    if (!selectedHeadNode) return [];
    if (selectedHeadNode.gpuCards && selectedHeadNode.gpuCards.length > 0) {
      return selectedHeadNode.gpuCards;
    }
    const perCard = Math.round(selectedHeadNode.vramTotalGb / Math.max(1, selectedHeadNode.gpuCount));
    return Array.from({ length: Math.max(1, selectedHeadNode.gpuCount) }, (_, idx) => ({
      index: idx,
      name: selectedHeadNode.gpuModel,
      vramTotalGb: perCard,
      vramUsedGb: 0,
      utilPct: 0,
      tempC: 35,
    }));
  }, [selectedHeadNode]);

  return (
    <div className="h-full flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
      {/* 顶部标题与核心 KPI 栏 */}
      <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-5">
          <h1 className="text-sm font-semibold text-slate-900">模型部署</h1>
          <div className="h-4 w-px bg-slate-200 hidden sm:block" />
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
            <span>
              部署服务 <strong className="text-slate-900">{summary.total}</strong>
            </span>
            <span>
              运行中 <strong className="text-[#059669]">{summary.running}</strong>
            </span>
            <span>
              多机并行 <strong className="text-[#2563EB]">{summary.multiNode}</strong>
            </span>
            <span>
              已挂载网关 <strong className="text-slate-900">{summary.mounted}</strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onGoToNodes && (
            <button
              type="button"
              onClick={onGoToNodes}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Server size={13} /> 算力节点 ({summary.readyNodes}/{nodes.length})
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenWizard}
            className="px-3.5 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus size={14} /> 新建模型部署
          </button>
        </div>
      </div>

      {/* 筛选栏 */}
      <div className="px-5 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1.5 text-xs">
          {[
            { id: '', label: '全部' },
            { id: 'running', label: '运行中' },
            { id: 'stopped', label: '已停止' },
            { id: 'failed', label: '部署失败' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id as '' | ModelDeployment['status'])}
              className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                statusFilter === item.id
                  ? 'bg-[#EFF6FF] text-[#2563EB] font-medium'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <input
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="搜索服务名、网关模型别名或端点..."
          className="h-8 px-3 w-64 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#2563EB]"
        />
      </div>

      {/* 部署列表 */}
      <div className="flex-1 overflow-auto">
        <table className="w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 sticky top-0 z-10">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-slate-500 whitespace-nowrap">服务名称 / 网关别名</th>
              <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">引擎与运行模式</th>
              <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">目标节点与 GPU 卡</th>
              <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">内网端点与性能</th>
              <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">状态</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500 whitespace-nowrap">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {filteredDeployments.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-16 text-center text-slate-500">
                  <div className="text-sm font-medium text-slate-700 mb-1">暂无模型推理部署</div>
                  <div className="text-xs text-slate-400 mb-4">
                    {summary.readyNodes > 0
                      ? '可直接在已就绪的 Linux GPU 节点上一键拉起 vLLM / SGLang / Ollama 服务'
                      : '请先在「算力节点」接入一台带 GPU 的 Linux 服务器，再发起部署'}
                  </div>
                  <div className="inline-flex items-center gap-2">
                    {summary.readyNodes === 0 && onGoToNodes && (
                      <button
                        type="button"
                        onClick={onGoToNodes}
                        className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
                      >
                        前往接入算力节点
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleOpenWizard}
                      className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#2563EB] rounded-lg cursor-pointer"
                    >
                      新建模型部署
                    </button>
                  </div>
                </td>
              </tr>
            ) : (
              filteredDeployments.map((dep) => {
                const head = nodes.find((n) => n.id === dep.headNodeId);
                const statusInfo = STATUS_META[dep.status] || STATUS_META.stopped;
                const gpuLabel = dep.gpuIndices?.length
                  ? `GPU #${dep.gpuIndices.join(',')}`
                  : `TP=${dep.tensorParallel}`;
                const modeLabel = dep.deployMode === 'baremetal_systemd' ? '裸机进程' : 'Docker GPU';

                return (
                  <tr key={dep.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 max-w-[195px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium text-slate-900 truncate" title={dep.name}>
                          {dep.name}
                        </span>
                        {dep.mountedChannelId && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] text-[10px] font-medium whitespace-nowrap">
                            已入网关
                          </span>
                        )}
                      </div>
                      <div
                        className="font-mono text-[11px] text-slate-500 mt-0.5 truncate"
                        title={dep.gatewayModelAlias}
                      >
                        {dep.gatewayModelAlias}
                      </div>
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap">
                      <div className="text-slate-800 font-medium">
                        {dep.engine} · {dep.quantization}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                        {modeLabel} · {dep.topology === 'multi_node' ? `TP=${dep.tensorParallel} PP=${dep.pipelineParallel}` : `TP=${dep.tensorParallel}`}
                      </div>
                    </td>
                    <td className="px-2.5 py-3 max-w-[160px]">
                      <div className="font-mono text-[11px] text-slate-800 truncate" title={head?.name || dep.headNodeId}>
                        {head?.name || dep.headNodeId}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5 truncate">
                        {gpuLabel}
                        {dep.workerNodeIds.length > 0 && ` · +${dep.workerNodeIds.length}机`}
                      </div>
                    </td>
                    <td className="px-2.5 py-3 max-w-[185px]">
                      <div className="font-mono text-[11px] text-slate-700 truncate" title={dep.internalEndpoint}>
                        {dep.internalEndpoint.replace(/^https?:\/\//, '')}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums whitespace-nowrap">
                        {dep.status === 'running'
                          ? `${dep.qps} QPS · ${dep.avgTtftMs}ms`
                          : dep.lastError
                          ? dep.lastError.slice(0, 26)
                          : '服务未运行'}
                      </div>
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${statusInfo.cls}`}>
                        {statusInfo.label}
                      </span>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailDepId(dep.id);
                            setDetailTab('pipeline');
                          }}
                          className="text-[#2563EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileCode2 size={13} /> 流水线与日志
                        </button>
                        <button
                          type="button"
                          disabled={dep.status !== 'running'}
                          onClick={() => {
                            setTestTarget(dep);
                            setTestResult(null);
                          }}
                          className="text-slate-700 hover:text-[#2563EB] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Terminal size={13} /> 实测
                        </button>
                        {!dep.mountedChannelId && dep.status === 'running' && (
                          <button
                            type="button"
                            onClick={() => {
                              mountDeploymentToChannel(dep.id);
                              toast.success('已挂载至统一网关渠道');
                            }}
                            className="text-[#059669] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Link2 size={12} /> 挂载
                          </button>
                        )}
                        {dep.status === 'running' ? (
                          <button
                            type="button"
                            disabled={actionBusyKey === `${dep.id}:stop`}
                            onClick={() => handleLifecycleAction(dep, 'stop')}
                            className="text-[#B45309] hover:underline inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                          >
                            <Square size={11} /> 停止
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={actionBusyKey === `${dep.id}:start`}
                            onClick={() => handleLifecycleAction(dep, 'start')}
                            className="text-[#059669] hover:underline inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                          >
                            <Play size={11} /> 启动
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(dep)}
                          className="text-slate-400 hover:text-[#DC2626] inline-flex items-center cursor-pointer"
                          aria-label={`卸载服务 ${dep.name}`}
                          title="卸载服务"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 抽屉 1：新建 Linux GPU 模型部署向导（4 步骤 + 实时显存/磁盘前置校验 + 脚本预览） */}
      {wizardOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => !deploying && setWizardOpen(false)} />
          <form
            onSubmit={handleDeploySubmit}
            className="relative w-full max-w-[720px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Rocket size={16} className="text-[#2563EB]" />
                <h3 className="text-sm font-semibold text-slate-900">新建 Linux GPU 模型推理部署</h3>
              </div>
              <button
                type="button"
                disabled={deploying}
                onClick={() => setWizardOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {/* Step 1: 目标 Linux 服务器与 GPU 卡分配 */}
              <section className="border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-slate-900 flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#EFF6FF] text-[#2563EB] inline-flex items-center justify-center text-[11px] font-bold">
                      1
                    </span>
                    选择目标 Linux 算力节点与 GPU 卡
                  </div>
                  {onGoToNodes && (
                    <button
                      type="button"
                      onClick={() => {
                        setWizardOpen(false);
                        onGoToNodes();
                      }}
                      className="text-[11px] text-[#2563EB] hover:underline cursor-pointer"
                    >
                      去算力节点接入/体检 →
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block font-medium text-slate-700 mb-1">Head 主算力服务器</label>
                    <GlassSelect
                      value={form.headNodeId}
                      onChange={(e) => handleHeadNodeChange(e.target.value)}
                      className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg font-mono text-xs"
                    >
                      {nodes.length === 0 && <option value="">暂无可用节点</option>}
                      {nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.name} · {n.host} · {n.gpuCount}×{n.gpuModel}
                        </option>
                      ))}
                    </GlassSelect>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">部署拓扑</label>
                    <GlassSelect
                      value={form.topology}
                      onChange={(e) => {
                        const nextTopo = e.target.value as 'single_node' | 'multi_node';
                        setForm((prev) => ({
                          ...prev,
                          topology: nextTopo,
                          pipelineParallel: nextTopo === 'multi_node' ? Math.max(2, prev.workerNodeIds.length + 1) : 1,
                        }));
                      }}
                      className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs"
                    >
                      <option value="single_node">单机部署</option>
                      <option value="multi_node">多机 Ray 分布式</option>
                    </GlassSelect>
                  </div>
                </div>

                {selectedHeadNode && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-3 text-slate-600 font-mono">
                      <span>{selectedHeadNode.osVersion || 'Ubuntu Linux'}</span>
                      <span>CUDA {selectedHeadNode.cudaVersion || '未体检'}</span>
                      <span>
                        磁盘余量 {selectedHeadNode.diskFreeGb ?? '--'}GB ({selectedHeadNode.modelCacheDir || '/data/models'})
                      </span>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded font-medium ${
                        selectedHeadNode.status === 'online' || selectedHeadNode.status === 'busy'
                          ? 'bg-[#ECFDF5] text-[#059669]'
                          : 'bg-[#FEF2F2] text-[#DC2626]'
                      }`}
                    >
                      {selectedHeadNode.status === 'online'
                        ? '已连通就绪'
                        : selectedHeadNode.status === 'busy'
                        ? '高载在线'
                        : '未就绪/需先体检'}
                    </span>
                  </div>
                )}

                {/* 逐卡勾选 GPU */}
                {availableGpuCards.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="font-medium text-slate-700">
                        指定运行 GPU 卡（已选 {form.gpuIndices.length} 张 → 自动设置 TP={form.tensorParallel}）
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const all = availableGpuCards.map((c) => c.index);
                          setForm((prev) => ({ ...prev, gpuIndices: all, tensorParallel: all.length }));
                        }}
                        className="text-[11px] text-[#2563EB] hover:underline cursor-pointer"
                      >
                        全选全部 GPU
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {availableGpuCards.map((card) => {
                        const checked = form.gpuIndices.includes(card.index);
                        const freeGb = Math.max(0, card.vramTotalGb - card.vramUsedGb);
                        return (
                          <button
                            key={card.index}
                            type="button"
                            onClick={() => toggleGpuIndex(card.index)}
                            className={`text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                              checked
                                ? 'border-[#2563EB] bg-[#EFF6FF]/70 text-slate-900'
                                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between font-mono text-[11px]">
                              <span className="font-semibold">GPU #{card.index}</span>
                              <span
                                className={
                                  checked
                                    ? 'text-[#2563EB] font-medium'
                                    : card.utilPct > 50
                                    ? 'text-amber-600'
                                    : 'text-slate-400'
                                }
                              >
                                {checked ? '已选' : card.utilPct > 50 ? '高载' : '空闲'}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-500 mt-1 tabular-nums">
                              余 {freeGb}/{card.vramTotalGb}GB · {card.utilPct}%
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {form.topology === 'multi_node' && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1.5">
                      选择多机 Ray Worker 节点（每新增 1 台自动递增 Pipeline Parallel）
                    </label>
                    <div className="space-y-1.5">
                      {nodes
                        .filter((n) => n.id !== form.headNodeId)
                        .map((n) => (
                          <label
                            key={n.id}
                            className="flex items-center justify-between px-3 py-2 bg-white border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50"
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={form.workerNodeIds.includes(n.id)}
                                onChange={() => toggleWorker(n.id)}
                                className="rounded border-slate-300 text-[#2563EB]"
                              />
                              <span className="font-medium text-slate-800">{n.name}</span>
                              <span className="font-mono text-[11px] text-slate-400">{n.host}</span>
                            </div>
                            <span className="text-[11px] text-slate-500 font-mono">
                              {n.gpuCount}×{n.gpuModel} ({n.vramTotalGb}GB)
                            </span>
                          </label>
                        ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Step 2: 模型权重来源与服务标识 */}
              <section className="border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="font-semibold text-slate-900 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#EFF6FF] text-[#2563EB] inline-flex items-center justify-center text-[11px] font-bold">
                    2
                  </span>
                  模型权重来源与统一网关别名（仅限开源模型）
                </div>

                {/* 从模型配置快速选用开源模型（闭源模型灰置禁用） */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
                  <label className="block text-[11px] font-medium text-slate-700">
                    从「模型配置」快捷选用开源模型（闭源模型已自动禁用）
                  </label>
                  <GroupedModelSelect
                    value={form.gatewayModelAlias}
                    onChange={(modelId) => {
                      const picked = db.models.find((m) => m.id === modelId);
                      if (!picked) return;
                      const inferred = inferModelParamBillions(picked.id);
                      const defaultRepo =
                        picked.id.includes('/')
                          ? picked.id
                          : picked.id.toLowerCase().includes('qwen')
                            ? `Qwen/${picked.id}`
                            : picked.id.toLowerCase().includes('deepseek')
                              ? `deepseek-ai/${picked.id}`
                              : picked.id;
                      setForm((prev) => ({
                        ...prev,
                        modelId: picked.id,
                        gatewayModelAlias: picked.id,
                        modelSourceRepo: defaultRepo,
                        modelParamBillions: inferred,
                        name: `${picked.alias || picked.id} 推理服务`,
                      }));
                      toast.success(`已填充开源模型 ${picked.id}`);
                    }}
                    models={db.models}
                    channels={db.channels}
                    deployments={db.deployments || []}
                    disabledReasonFn={(m) => (!m.isOpenSource ? '闭源模型不可私有化部署' : null)}
                    placeholder="可选：按渠道浏览并快捷填充已登记的开源模型..."
                  />
                </div>

                {matchedClosedSourceModel && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                    <div>
                      <span className="font-semibold">前置阻断：</span>
                      模型 <span className="font-mono font-semibold">{matchedClosedSourceModel.id}</span> 在「模型配置」中为<strong>闭源模型</strong>，无法拉取开放权重进行私有 GPU 部署。请更换为开源模型，或前往「模型管理 → 模型配置」修正该模型的开源属性。
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {SOURCE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          modelSource: opt.id,
                          modelSourceRepo:
                            opt.id === 'local_path' && selectedHeadNode?.cachedModels?.[0]
                              ? selectedHeadNode.cachedModels[0].path
                              : prev.modelSourceRepo,
                        }))
                      }
                      className={`px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        form.modelSource === opt.id
                          ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB] font-medium'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* 本机已缓存权重快捷点选 */}
                {selectedHeadNode?.cachedModels && selectedHeadNode.cachedModels.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                    <div className="text-[11px] text-slate-500 mb-1.5 flex items-center gap-1.5">
                      <HardDrive size={12} /> 检测到目标服务器已缓存权重（点击免下载直接挂载）：
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedHeadNode.cachedModels.map((cm) => (
                        <button
                          key={cm.path}
                          type="button"
                          onClick={() => handlePickCachedWeight(cm.name, cm.path)}
                          className="px-2 py-1 bg-white border border-slate-200 hover:border-[#2563EB] rounded text-[11px] font-mono text-slate-700 cursor-pointer"
                        >
                          {cm.name} ({cm.sizeGb}GB)
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 训练产出快捷点选 */}
                {form.modelSource === 'training_checkpoint' && completedTrainJobs.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                    <div className="text-[11px] text-slate-500 mb-1.5">已完成微调训练产物：</div>
                    <div className="flex flex-wrap gap-1.5">
                      {completedTrainJobs.map((job) => (
                        <button
                          key={job.id}
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              name: `${job.name} 推理服务`,
                              sourceTrainingJobId: job.id,
                              modelSourceRepo: `/data/checkpoints/${job.outputModelId}`,
                              modelId: job.outputModelId,
                              gatewayModelAlias: job.outputModelId,
                              modelParamBillions: inferModelParamBillions(job.outputModelId),
                            }))
                          }
                          className="px-2 py-1 bg-white border border-slate-200 hover:border-[#2563EB] rounded text-[11px] font-mono text-slate-700 cursor-pointer"
                        >
                          {job.outputModelId}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block font-medium text-slate-700 mb-1">
                      <span className="text-red-500 mr-1">*</span>
                      {form.modelSource === 'local_path' || form.modelSource === 'training_checkpoint'
                        ? '服务器本地权重绝对路径'
                        : '模型仓库 Repo ID'}
                    </label>
                    <input
                      value={form.modelSourceRepo}
                      onChange={(e) => {
                        const val = e.target.value;
                        const inferred = inferModelParamBillions(val);
                        const slug = (val.split('/').pop() || val)
                          .toLowerCase()
                          .replace(/[^a-z0-9._-]+/g, '-');
                        setForm((prev) => ({
                          ...prev,
                          modelSourceRepo: val,
                          modelParamBillions: inferred,
                          modelId: slug,
                          gatewayModelAlias: slug,
                          name: prev.name || `${val.split('/').pop() || '模型'} 推理服务`,
                        }));
                      }}
                      placeholder={SOURCE_OPTIONS.find((s) => s.id === form.modelSource)?.placeholder}
                      className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">参数量级 (B)</label>
                    <input
                      type="number"
                      step="0.5"
                      min={0.5}
                      max={1000}
                      value={form.modelParamBillions}
                      onChange={(e) => setForm({ ...form, modelParamBillions: Number(e.target.value) || 7 })}
                      className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      <span className="text-red-500 mr-1">*</span>部署服务名称
                    </label>
                    <input
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="例如：Qwen2.5-7B 生产推理服务"
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">统一网关 model 别名</label>
                    <input
                      value={form.gatewayModelAlias}
                      onChange={(e) => setForm({ ...form, gatewayModelAlias: e.target.value })}
                      placeholder="例如：qwen2.5-7b-instruct"
                      className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                {(form.modelSource === 'huggingface' || form.modelSource === 'hf_mirror') && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      HuggingFace Access Token（选填，拉取 Llama/Gemma 等受限权重时使用，仅存服务端）
                    </label>
                    <input
                      type="password"
                      value={form.hfToken}
                      onChange={(e) => setForm({ ...form, hfToken: e.target.value })}
                      placeholder="hf_..."
                      className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                )}
              </section>

              {/* Step 3: 推理引擎、运行模式与安全鉴权 */}
              <section className="border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="font-semibold text-slate-900 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#EFF6FF] text-[#2563EB] inline-flex items-center justify-center text-[11px] font-bold">
                    3
                  </span>
                  推理引擎、运行模式与端口配置
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">推理引擎</label>
                    <GlassSelect
                      value={form.engine}
                      onChange={(e) => setForm({ ...form, engine: e.target.value as ModelDeployment['engine'] })}
                      className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="vLLM">vLLM</option>
                      <option value="SGLang">SGLang</option>
                      <option value="Ollama">Ollama</option>
                      <option value="TensorRT-LLM">TensorRT-LLM</option>
                      <option value="TGI">TGI</option>
                    </GlassSelect>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">宿主机运行模式</label>
                    <GlassSelect
                      value={form.deployMode}
                      onChange={(e) => setForm({ ...form, deployMode: e.target.value as DeployRuntimeMode })}
                      className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="docker_gpu">Docker GPU 容器</option>
                      <option value="baremetal_systemd">裸机 Conda/Systemd</option>
                    </GlassSelect>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">量化精度</label>
                    <GlassSelect
                      value={form.quantization}
                      onChange={(e) =>
                        setForm({ ...form, quantization: e.target.value as ModelDeployment['quantization'] })
                      }
                      className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="FP8">FP8</option>
                      <option value="AWQ-INT4">AWQ-INT4</option>
                      <option value="BF16">BF16</option>
                      <option value="FP16">FP16</option>
                    </GlassSelect>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">上下文长度</label>
                    <input
                      type="number"
                      min={1024}
                      max={131072}
                      step={1024}
                      value={form.maxModelLen}
                      onChange={(e) => setForm({ ...form, maxModelLen: Number(e.target.value) || 8192 })}
                      className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">显存占用上限</label>
                    <input
                      type="number"
                      step="0.05"
                      min={0.5}
                      max={0.95}
                      value={form.gpuMemoryUtil}
                      onChange={(e) => setForm({ ...form, gpuMemoryUtil: Number(e.target.value) || 0.88 })}
                      className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">监听端口</label>
                    <input
                      type="number"
                      min={1024}
                      max={65535}
                      value={form.listenPort}
                      onChange={(e) => setForm({ ...form, listenPort: Number(e.target.value) || 8000 })}
                      className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">推理鉴权 Key</label>
                    <input
                      type="password"
                      value={form.serviceApiKey}
                      onChange={(e) => setForm({ ...form, serviceApiKey: e.target.value })}
                      placeholder="留空自动签发"
                      className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={form.autoMountGateway}
                    onChange={(e) => setForm({ ...form, autoMountGateway: e.target.checked })}
                    className="rounded border-slate-300 text-[#2563EB]"
                  />
                  <span>部署健康探针通过后，自动注册模型并挂载至「模型与渠道 · 供应商渠道」</span>
                </label>
              </section>

              {/* Step 4: 实时显存/磁盘预算 + 前置体检清单 + Linux 执行脚本预览 */}
              <section className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/50">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-slate-900 flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#EFF6FF] text-[#2563EB] inline-flex items-center justify-center text-[11px] font-bold">
                      4
                    </span>
                    前置资源体检与部署脚本预览
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                      preflight.passed ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FEF2F2] text-[#DC2626]'
                    }`}
                  >
                    {preflight.passed ? '全部阻断项已通过' : `存在 ${preflight.blockers.length} 项阻断`}
                  </span>
                </div>

                {/* 显存/磁盘实时预算四格 */}
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="bg-white border border-slate-200 rounded-lg py-2 px-2">
                    <div className="text-[10px] text-slate-500">权重显存</div>
                    <div className="font-mono text-xs font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {preflight.estimate.weightGb} GB
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg py-2 px-2">
                    <div className="text-[10px] text-slate-500">KV Cache 预估</div>
                    <div className="font-mono text-xs font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {preflight.estimate.kvCacheGb} GB
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg py-2 px-2">
                    <div className="text-[10px] text-slate-500">单卡需求 / 总计</div>
                    <div className="font-mono text-xs font-semibold text-[#2563EB] mt-0.5 tabular-nums">
                      {preflight.estimate.perGpuVramGb} / {preflight.estimate.totalVramGb} GB
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg py-2 px-2">
                    <div className="text-[10px] text-slate-500">磁盘所需空间</div>
                    <div className="font-mono text-xs font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {preflight.estimate.requiredDiskGb} GB
                    </div>
                  </div>
                </div>

                {/* 逐项前置体检列表 */}
                <div className="space-y-1.5">
                  {preflight.checks.map((chk) => (
                    <div
                      key={chk.key}
                      className={`px-3 py-2 rounded-lg border flex items-start gap-2 text-[11px] ${
                        chk.ok
                          ? 'bg-white border-slate-200 text-slate-700'
                          : chk.severity === 'blocker'
                          ? 'bg-[#FEF2F2] border-red-200 text-[#B91C1C]'
                          : 'bg-[#FFFBEB] border-amber-200 text-[#92400E]'
                      }`}
                    >
                      {chk.ok ? (
                        <CheckCircle2 size={14} className="text-[#059669] shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle
                          size={14}
                          className={`shrink-0 mt-0.5 ${chk.severity === 'blocker' ? 'text-[#DC2626]' : 'text-[#D97706]'}`}
                        />
                      )}
                      <div className="min-w-0">
                        <span className="font-semibold">{chk.label}：</span>
                        <span>{chk.detail}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* 完整 Linux 部署脚本预览 */}
                <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-900">
                  <div className="px-3 py-2 bg-slate-800 flex items-center justify-between text-[11px] text-slate-300">
                    <span className="font-mono flex items-center gap-1.5">
                      <Terminal size={12} /> 即将下发至 {selectedHeadNode?.host || '目标节点'} 的 Linux 执行脚本
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyText(scriptPreview.fullScript, '完整 Linux 部署脚本')}
                      className="text-blue-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy size={12} /> 复制脚本
                    </button>
                  </div>
                  <pre className="p-3 text-[11px] font-mono text-slate-100 overflow-x-auto max-h-48 leading-relaxed whitespace-pre">
                    {scriptPreview.fullScript}
                  </pre>
                </div>
              </section>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
              <div className="text-[11px] min-w-0 truncate">
                {preflight.passed ? (
                  <span className="text-slate-500">前置校验通过，点击后将执行 6 阶段可观测部署流水线</span>
                ) : (
                  <span className="text-[#DC2626] font-medium" title={preflight.blockers[0]}>
                    阻断：{preflight.blockers[0]}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deploying}
                  onClick={() => setWizardOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={!preflight.passed || deploying}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Rocket size={13} /> {deploying ? '正在执行部署流水线...' : '下发并执行 6 阶段部署'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* 抽屉 2：6 阶段部署流水线与 Day-2 运维日志 */}
      {detailDep && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setDetailDepId(null)} />
          <div className="relative w-full max-w-[680px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 truncate">{detailDep.name}</h3>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${(STATUS_META[detailDep.status] || STATUS_META.stopped).cls}`}>
                    {(STATUS_META[detailDep.status] || STATUS_META.stopped).label}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-500 mt-0.5 truncate">
                  {detailDep.internalEndpoint} · {detailDep.engine} · {detailDep.quantization}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailDepId(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Day-2 快捷运维操作条 */}
            <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-4">
                {[
                  { id: 'pipeline', label: '6 阶段部署流水线' },
                  { id: 'logs', label: '实时日志与接入代码' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailTab(t.id as 'pipeline' | 'logs')}
                    className={`pb-1 border-b-2 font-medium cursor-pointer ${
                      detailTab === t.id
                        ? 'border-[#2563EB] text-[#2563EB]'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={actionBusyKey === `${detailDep.id}:health`}
                  onClick={() => handleLifecycleAction(detailDep, 'health')}
                  className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-100 rounded text-[11px] text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Activity size={12} /> 健康探针
                </button>
                <button
                  type="button"
                  disabled={actionBusyKey === `${detailDep.id}:restart`}
                  onClick={() => handleLifecycleAction(detailDep, 'restart')}
                  className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-100 rounded text-[11px] text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCw size={12} /> 重启
                </button>
                {detailDep.status === 'failed' && (
                  <button
                    type="button"
                    disabled={actionBusyKey === `${detailDep.id}:retry`}
                    onClick={() => handleRetryDeploy(detailDep)}
                    className="px-2.5 py-1 bg-[#2563EB] text-white rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Rocket size={12} /> 重试部署
                  </button>
                )}
                {detailDep.status === 'running' ? (
                  <button
                    type="button"
                    disabled={actionBusyKey === `${detailDep.id}:stop`}
                    onClick={() => handleLifecycleAction(detailDep, 'stop')}
                    className="px-2.5 py-1 bg-white border border-amber-200 text-[#B45309] hover:bg-amber-50 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Square size={11} /> 停止
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={actionBusyKey === `${detailDep.id}:start`}
                    onClick={() => handleLifecycleAction(detailDep, 'start')}
                    className="px-2.5 py-1 bg-white border border-emerald-200 text-[#059669] hover:bg-emerald-50 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Play size={11} /> 启动
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {detailTab === 'pipeline' && (
                <>
                  {detailDep.lastError && (
                    <div className="p-3 rounded-lg bg-[#FEF2F2] border border-red-200 text-[#B91C1C] flex items-start gap-2">
                      <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">最近一次部署异常</div>
                        <div className="mt-0.5 font-mono text-[11px]">{detailDep.lastError}</div>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2.5">
                    {(detailDep.deployStages || []).length === 0 ? (
                      <div className="p-6 text-center text-slate-400 border border-dashed border-slate-200 rounded-lg">
                        该服务暂无阶段流水线记录
                      </div>
                    ) : (
                      (detailDep.deployStages || []).map((st, idx) => (
                        <div key={`${st.key}_${idx}`} className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-700 font-mono text-[11px] inline-flex items-center justify-center font-semibold">
                                {idx + 1}
                              </span>
                              <span className="font-semibold text-slate-900">{st.title}</span>
                            </div>
                            <div className="flex items-center gap-2 tabular-nums">
                              {st.durationMs != null && (
                                <span className="font-mono text-[11px] text-slate-400">{st.durationMs}ms</span>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                                  st.status === 'success'
                                    ? 'bg-[#ECFDF5] text-[#059669]'
                                    : st.status === 'failed'
                                    ? 'bg-[#FEF2F2] text-[#DC2626]'
                                    : st.status === 'running'
                                    ? 'bg-[#EFF6FF] text-[#2563EB]'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {st.status === 'success'
                                  ? '通过'
                                  : st.status === 'failed'
                                  ? '失败'
                                  : st.status === 'running'
                                  ? '执行中'
                                  : st.status === 'skipped'
                                  ? '已跳过'
                                  : '等待中'}
                              </span>
                            </div>
                          </div>
                          {st.command && (
                            <pre className="bg-slate-900 text-slate-200 rounded p-2.5 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-words">
                              $ {st.command}
                            </pre>
                          )}
                          {st.output && (
                            <div className="bg-slate-50 border border-slate-200 rounded p-2.5 text-slate-700 font-mono text-[11px] whitespace-pre-wrap break-words">
                              {st.output}
                            </div>
                          )}
                          {st.error && (
                            <div className="bg-[#FEF2F2] border border-red-200 rounded p-2.5 text-[#B91C1C] font-mono text-[11px] whitespace-pre-wrap break-words">
                              {st.error}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {detailDep.generatedCommand && (
                    <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-900">
                      <div className="px-3 py-2 bg-slate-800 flex items-center justify-between text-[11px] text-slate-300">
                        <span className="font-mono">完整宿主机启动脚本</span>
                        <button
                          type="button"
                          onClick={() => handleCopyText(detailDep.generatedCommand || '', '完整启动脚本')}
                          className="text-blue-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy size={12} /> 复制
                        </button>
                      </div>
                      <pre className="p-3 text-[11px] font-mono text-slate-100 overflow-x-auto max-h-56 whitespace-pre">
                        {detailDep.generatedCommand}
                      </pre>
                    </div>
                  )}
                </>
              )}

              {detailTab === 'logs' && (
                <>
                  <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-900">
                    <div className="px-3.5 py-2 bg-slate-800 flex items-center justify-between text-[11px] text-slate-300">
                      <span className="font-mono flex items-center gap-1.5">
                        <Terminal size={12} /> {detailDep.containerName || detailDep.id} · 容器/进程日志
                      </span>
                      <button
                        type="button"
                        disabled={refreshingLogs}
                        onClick={() => handleLifecycleAction(detailDep, 'logs')}
                        className="text-blue-300 hover:text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw size={12} className={refreshingLogs ? 'animate-spin' : ''} /> 刷新实时日志
                      </button>
                    </div>
                    <pre className="p-3.5 text-[11px] font-mono text-emerald-200 overflow-x-auto max-h-64 leading-relaxed whitespace-pre-wrap">
                      {(detailDep.runtimeLogs || []).length > 0
                        ? (detailDep.runtimeLogs || []).join('\n')
                        : '暂无日志输出，点击右上角「刷新实时日志」从远端节点拉取'}
                    </pre>
                  </div>

                  {/* OpenAI 兼容网关接入代码 */}
                  {(() => {
                    const snips = buildClientSnippets(detailDep);
                    return (
                      <div className="space-y-3">
                        <div className="border border-slate-200 rounded-lg overflow-hidden">
                          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                            <span className="font-medium text-slate-800 flex items-center gap-1.5">
                              <ShieldCheck size={13} className="text-[#2563EB]" /> 统一网关 cURL 调用示例
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyText(snips.curl, 'cURL 调用命令')}
                              className="text-[#2563EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Copy size={12} /> 复制
                            </button>
                          </div>
                          <pre className="p-3 bg-white font-mono text-[11px] text-slate-700 overflow-x-auto whitespace-pre">
                            {snips.curl}
                          </pre>
                        </div>

                        <div className="border border-slate-200 rounded-lg overflow-hidden">
                          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                            <span className="font-medium text-slate-800 flex items-center gap-1.5">
                              <Layers size={13} className="text-[#2563EB]" /> OpenAI Python SDK 接入代码
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyText(snips.python, 'Python SDK 接入代码')}
                              className="text-[#2563EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Copy size={12} /> 复制
                            </button>
                          </div>
                          <pre className="p-3 bg-white font-mono text-[11px] text-slate-700 overflow-x-auto whitespace-pre">
                            {snips.python}
                          </pre>
                        </div>
                      </div>
                    );
                  })()}
                </>
              )}
            </div>
          </div>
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
              <button
                type="button"
                onClick={() => setTestTarget(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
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
                  className="w-full p-3 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              {testResult && (
                <div
                  className={`rounded-lg border p-3.5 space-y-2 ${
                    testResult.ok ? 'bg-slate-50 border-slate-200' : 'bg-[#FEF2F2] border-red-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`font-semibold ${testResult.ok ? 'text-[#059669]' : 'text-[#DC2626]'}`}>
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
                className="px-4 py-1.5 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Send size={13} /> {testing ? '推理执行中...' : '发送实测请求'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="确认卸载并删除模型部署"
        description={`确定卸载部署服务「${deleteTarget?.name || ''}」吗？操作将停止远端容器/进程并同步移除已挂载的网关渠道。`}
        confirmLabel="确认卸载"
        danger
        onConfirm={() => {
          if (deleteTarget) {
            void handleLifecycleAction(deleteTarget, 'undeploy');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
