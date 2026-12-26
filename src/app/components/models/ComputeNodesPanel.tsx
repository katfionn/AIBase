import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Activity,
  Edit2,
  Trash2,
  X,
  Server,
  Terminal,
  Copy,
  CheckCircle2,
  AlertTriangle,
  HardDrive,
  Shield,
  Wrench,
  Rocket,
  KeyRound,
  Cpu,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../../store/platformStore';
import type { ComputeNode } from '../../types/platform';
import {
  bootstrapComputeNode,
  fetchNodeAgentScript,
  inspectComputeNode,
  saveComputeNodeCredentials,
} from '../../services/dataAdapter';
import { ConfirmModal } from '../platform/ConfirmModal';
import { GlassSelect } from '../obsidian/GlassSelect';

const ROLE_LABEL: Record<ComputeNode['role'], string> = {
  training: '训练专用',
  inference: '推理专用',
  hybrid: '训推一体',
};

const STATUS_META: Record<ComputeNode['status'], { label: string; cls: string }> = {
  online: { label: '在线就绪', cls: 'bg-[#ECFDF5] text-[#059669]' },
  busy: { label: '高载运行', cls: 'bg-[#EFF6FF] text-[#2563EB]' },
  maintenance: { label: '待初始化', cls: 'bg-[#FFFBEB] text-[#B45309]' },
  unverified: { label: '待接入体检', cls: 'bg-slate-100 text-slate-600' },
  offline: { label: '离线异常', cls: 'bg-[#FEF2F2] text-[#DC2626]' },
};

interface NodeFormState {
  name: string;
  host: string;
  sshPort: number;
  sshUser: string;
  connectionMode: 'ssh' | 'agent';
  sshAuthType: 'private_key' | 'password';
  rawPrivateKey: string;
  rawPassword: string;
  rawPassphrase: string;
  sshCredentialMasked: string;
  hasSshCredential: boolean;
  region: string;
  role: ComputeNode['role'];
  runtime: ComputeNode['runtime'];
  modelCacheDir: string;
  tagsText: string;
  autoInspectAfterSave: boolean;
}

const DEFAULT_NODE_FORM: NodeFormState = {
  name: '',
  host: '',
  sshPort: 22,
  sshUser: 'root',
  connectionMode: 'ssh',
  sshAuthType: 'private_key',
  rawPrivateKey: '',
  rawPassword: '',
  rawPassphrase: '',
  sshCredentialMasked: '',
  hasSshCredential: false,
  region: '阿里云-华东杭州',
  role: 'inference',
  runtime: 'Docker + NCCL',
  modelCacheDir: '/data/models',
  tagsText: 'Linux, Cloud-GPU',
  autoInspectAfterSave: true,
};

interface ComputeNodesPanelProps {
  onQuickDeployFromNode?: (payload: { nodeId: string; localModelPath?: string; modelName?: string }) => void;
}

export function ComputeNodesPanel({ onQuickDeployFromNode }: ComputeNodesPanelProps) {
  const { db, runtimeMode, upsertComputeNode, deleteComputeNode, refreshFromServer } = usePlatform();
  const nodes = db.computeNodes || [];

  const [roleFilter, setRoleFilter] = useState<'' | ComputeNode['role']>('');
  const [searchText, setSearchText] = useState('');
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingNode, setEditingNode] = useState<ComputeNode | null>(null);
  const [form, setForm] = useState<NodeFormState>(DEFAULT_NODE_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ComputeNode | null>(null);

  // 节点详情 / 环境初始化 / Agent 接入抽屉
  const [detailNodeId, setDetailNodeId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'bootstrap' | 'agent'>('overview');
  const [bootstrapData, setBootstrapData] = useState<{
    script: string;
    stdout?: string;
    stderr?: string;
    message?: string;
  } | null>(null);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [agentScriptData, setAgentScriptData] = useState<{
    oneLiner: string;
    script: string;
    tokenMasked?: string;
  } | null>(null);

  const detailNode = useMemo(
    () => (detailNodeId ? nodes.find((n) => n.id === detailNodeId) || null : null),
    [nodes, detailNodeId]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deleteTarget) setDeleteTarget(null);
      else if (detailNodeId) setDetailNodeId(null);
      else if (drawerOpen && !saving) setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteTarget, detailNodeId, drawerOpen, saving]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return nodes.filter((n) => {
      if (roleFilter && n.role !== roleFilter) return false;
      if (
        q &&
        !n.name.toLowerCase().includes(q) &&
        !n.host.toLowerCase().includes(q) &&
        !n.gpuModel.toLowerCase().includes(q) &&
        !n.region.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [nodes, roleFilter, searchText]);

  const summary = useMemo(() => {
    const online = nodes.filter((n) => n.status === 'online' || n.status === 'busy').length;
    const gpuTotal = nodes.reduce((s, n) => s + n.gpuCount, 0);
    const gpuFree = nodes.reduce((s, n) => s + Math.max(0, n.gpuCount - n.gpuUsed), 0);
    const vramTotal = nodes.reduce((s, n) => s + n.vramTotalGb, 0);
    const vramFree = nodes.reduce((s, n) => s + Math.max(0, n.vramTotalGb - n.vramUsedGb), 0);
    const diskFree = nodes.reduce((s, n) => s + (n.diskFreeGb || 0), 0);
    return { online, total: nodes.length, gpuTotal, gpuFree, vramTotal, vramFree, diskFree };
  }, [nodes]);

  const openCreate = () => {
    setEditingNode(null);
    setForm(DEFAULT_NODE_FORM);
    setDrawerOpen(true);
  };

  const openEdit = (n: ComputeNode) => {
    setEditingNode(n);
    setForm({
      name: n.name,
      host: n.host,
      sshPort: n.sshPort || 22,
      sshUser: n.sshUser || 'root',
      connectionMode: n.connectionMode || 'ssh',
      sshAuthType: n.sshAuthType || 'private_key',
      rawPrivateKey: '',
      rawPassword: '',
      rawPassphrase: '',
      sshCredentialMasked: n.sshCredentialMasked || '',
      hasSshCredential: Boolean(n.hasSshCredential),
      region: n.region,
      role: n.role,
      runtime: n.runtime,
      modelCacheDir: n.modelCacheDir || '/data/models',
      tagsText: n.tags.join(', '),
      autoInspectAfterSave: false,
    });
    setDrawerOpen(true);
  };

  const openDetail = async (n: ComputeNode, initialTab: 'overview' | 'bootstrap' | 'agent' = 'overview') => {
    setDetailNodeId(n.id);
    setDetailTab(initialTab);
    setBootstrapData(null);
    setAgentScriptData(null);
    if (initialTab === 'bootstrap') {
      const res = await bootstrapComputeNode(runtimeMode, n.id, false);
      setBootstrapData({ script: res.script, message: res.message });
    } else if (initialTab === 'agent') {
      const res = await fetchNodeAgentScript(runtimeMode, n.id);
      setAgentScriptData({ oneLiner: res.oneLiner, script: res.script, tokenMasked: res.tokenMasked });
    }
  };

  const handleSwitchDetailTab = async (tab: 'overview' | 'bootstrap' | 'agent') => {
    setDetailTab(tab);
    if (!detailNode) return;
    if (tab === 'bootstrap' && !bootstrapData) {
      const res = await bootstrapComputeNode(runtimeMode, detailNode.id, false);
      setBootstrapData({ script: res.script, message: res.message });
    } else if (tab === 'agent' && !agentScriptData) {
      const res = await fetchNodeAgentScript(runtimeMode, detailNode.id);
      setAgentScriptData({ oneLiner: res.oneLiner, script: res.script, tokenMasked: res.tokenMasked });
    }
  };

  const handleInspect = async (n: ComputeNode) => {
    setInspectingId(n.id);
    try {
      const res = await inspectComputeNode(runtimeMode, n.id);
      if (runtimeMode === 'production') {
        await refreshFromServer();
      }
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } catch {
      toast.error('发起节点体检请求失败');
    } finally {
      setInspectingId(null);
    }
  };

  const handleRunRemoteBootstrap = async () => {
    if (!detailNode) return;
    setBootstrapping(true);
    try {
      const res = await bootstrapComputeNode(runtimeMode, detailNode.id, true);
      setBootstrapData({
        script: res.script,
        stdout: res.stdout,
        stderr: res.stderr,
        message: res.message,
      });
      if (runtimeMode === 'production') {
        await refreshFromServer();
      }
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch {
      toast.error('执行远端环境初始化失败');
    } finally {
      setBootstrapping(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHost = form.host.trim();
    const cleanName = form.name.trim();
    if (!cleanName || !cleanHost) {
      toast.error('请填写服务器名称与公网/内网 IP 或域名');
      return;
    }
    if (!/^[a-zA-Z0-9.-]{1,253}$/.test(cleanHost)) {
      toast.error('主机地址格式不合法，请输入标准 IPv4 或域名');
      return;
    }
    if (!/^\/[a-zA-Z0-9._/-]{1,120}$/.test(form.modelCacheDir.trim())) {
      toast.error('模型缓存目录须以 / 开头（例如 /data/models）');
      return;
    }
    if (form.connectionMode === 'ssh' && !editingNode) {
      if (form.sshAuthType === 'private_key' && !form.rawPrivateKey.trim()) {
        toast.error('SSH 私钥认证模式下请粘贴私钥内容 (PEM / OpenSSH)');
        return;
      }
      if (form.sshAuthType === 'password' && !form.rawPassword) {
        toast.error('SSH 密码认证模式下请输入登录密码');
        return;
      }
    }

    setSaving(true);
    try {
      const targetId = editingNode?.id || `node_${Date.now().toString().slice(-6)}`;
      const isNewRealNode = !editingNode;
      const baseNode: ComputeNode = editingNode
        ? {
            ...editingNode,
            name: cleanName,
            host: cleanHost,
            sshPort: Math.min(65535, Math.max(1, Number(form.sshPort) || 22)),
            sshUser: form.sshUser.trim() || 'root',
            connectionMode: form.connectionMode,
            sshAuthType: form.sshAuthType,
            region: form.region.trim() || '默认区域',
            role: form.role,
            runtime: form.runtime,
            modelCacheDir: form.modelCacheDir.trim() || '/data/models',
            tags: form.tagsText
              .split(/[,，]/)
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : {
            id: targetId,
            name: cleanName,
            host: cleanHost,
            sshPort: Math.min(65535, Math.max(1, Number(form.sshPort) || 22)),
            sshUser: form.sshUser.trim() || 'root',
            connectionMode: form.connectionMode,
            sshAuthType: form.sshAuthType,
            hasSshCredential: false,
            isDemoNode: false,
            region: form.region.trim() || '云端机房',
            role: form.role,
            gpuModel: '待 SSH/Agent 自动采集',
            gpuCount: 1,
            gpuUsed: 0,
            vramTotalGb: 24,
            vramUsedGb: 0,
            gpuUtilPct: 0,
            cpuCores: 16,
            ramTotalGb: 64,
            interconnect: 'PCIe / TCP',
            runtime: form.runtime,
            modelCacheDir: form.modelCacheDir.trim() || '/data/models',
            agentEndpoint: `http://${cleanHost}:8443/agent/v1`,
            apiTokenMasked: '未生成',
            hasApiToken: false,
            status: 'unverified',
            lastHeartbeatAt: '尚未采集',
            tags: form.tagsText
              .split(/[,，]/)
              .map((s) => s.trim())
              .filter(Boolean),
          };

      upsertComputeNode(baseNode);

      // 等待全栈快照落库后再写入服务端独立密钥与发起真实体检
      if (runtimeMode === 'production') {
        await new Promise((r) => setTimeout(r, 250));
      }

      if (form.connectionMode === 'ssh') {
        const hasNewCred =
          (form.sshAuthType === 'private_key' && form.rawPrivateKey.trim().length > 0) ||
          (form.sshAuthType === 'password' && form.rawPassword.length > 0);
        if (hasNewCred) {
          const credRes = await saveComputeNodeCredentials(runtimeMode, targetId, {
            sshAuthType: form.sshAuthType,
            sshPrivateKey: form.sshAuthType === 'private_key' ? form.rawPrivateKey.trim() : undefined,
            sshPassword: form.sshAuthType === 'password' ? form.rawPassword : undefined,
            sshPassphrase: form.rawPassphrase || undefined,
          });
          if (!credRes.ok) {
            toast.error(credRes.error || 'SSH 凭证保存失败');
          }
        }
      }

      setDrawerOpen(false);

      if (form.connectionMode === 'agent' && isNewRealNode) {
        if (runtimeMode === 'production') await refreshFromServer();
        toast.success('节点已登记，请复制一键 Agent 命令到目标 Linux 服务器执行');
        await openDetail(baseNode, 'agent');
      } else if (form.connectionMode === 'ssh' && form.autoInspectAfterSave) {
        toast.info(`正在通过 SSH 连接 ${cleanHost}:${baseNode.sshPort} 采集显卡与环境信息...`);
        await handleInspect(baseNode);
      } else {
        if (runtimeMode === 'production') await refreshFromServer();
        toast.success(editingNode ? '算力节点配置已更新' : 'Linux 算力节点已登记');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* 顶部标题与操作栏 */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-6 flex-wrap">
          <h1 className="text-base font-semibold text-slate-900">算力节点</h1>
          <div className="h-4 w-px bg-slate-200 hidden sm:block" />
          <div className="flex items-center gap-5 text-xs text-slate-600 tabular-nums flex-wrap">
            <span>
              在线节点 <strong className="text-emerald-600">{summary.online}</strong> / {summary.total}
            </span>
            <span>
              空闲 GPU <strong className="text-blue-600">{summary.gpuFree}</strong> / {summary.gpuTotal} 卡
            </span>
            <span>
              剩余显存 <strong className="text-slate-900">{summary.vramFree}</strong> / {summary.vramTotal} GB
            </span>
            <span>
              权重盘余量 <strong className="text-slate-900">{summary.diskFree} GB</strong>
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus size={14} /> 接入 Linux GPU 服务器
        </button>
      </div>

      {/* 主表格区 */}
      <div className="flex-1 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="搜索主机名、IP、GPU 型号或机房..."
              className="h-8 w-64 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
            />
            <GlassSelect
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as '' | ComputeNode['role'])}
              className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
            >
              <option value="">全部节点角色</option>
              <option value="hybrid">训推一体</option>
              <option value="inference">推理专用</option>
              <option value="training">训练专用</option>
            </GlassSelect>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 sticky top-0 z-10">
              <tr>
                <th className="px-4 py-3 text-left font-medium text-slate-500 whitespace-nowrap">服务器 / 接入方式</th>
                <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">系统与环境</th>
                <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">GPU 卡池与显存</th>
                <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">磁盘与缓存</th>
                <th className="px-3 py-3 text-left font-medium text-slate-500 whitespace-nowrap">状态</th>
                <th className="px-4 py-3 text-left font-medium text-slate-500 whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filtered.map((n) => {
                const vramPct = n.vramTotalGb > 0 ? Math.min(100, Math.round((n.vramUsedGb / n.vramTotalGb) * 100)) : 0;
                const env = n.envChecks;
                const envReadyCount = env
                  ? [env.sshReachable, env.nvidiaDriverOk, env.dockerOk || env.vllmOrPythonOk, env.diskSpaceOk].filter(Boolean).length
                  : 0;
                return (
                  <tr key={n.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 max-w-[230px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium text-slate-900 truncate" title={n.name}>{n.name}</span>
                        <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                          {n.isDemoNode ? '演示' : '自有'}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5 truncate" title={`${n.host}:${n.sshPort} · ${n.region}`}>
                        {n.connectionMode === 'agent' ? `Agent · ${n.host}` : `${n.sshUser || 'root'}@${n.host}:${n.sshPort}`}
                        {' · '}{n.region}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="text-slate-800 font-mono text-[11px] tabular-nums">
                        {n.osVersion ? n.osVersion.split('(')[0].trim().replace(' LTS', '') : 'Linux (待体检)'}
                        {n.cudaVersion ? ` · CUDA ${n.cudaVersion}` : ''}
                      </div>
                      {env ? (
                        <button
                          type="button"
                          onClick={() => openDetail(n, 'overview')}
                          className={`text-[11px] mt-0.5 hover:underline cursor-pointer tabular-nums ${
                            envReadyCount === 4 ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {envReadyCount}/4 就绪 · {env.nvidiaContainerRuntimeOk ? 'Docker GPU' : env.vllmOrPythonOk ? '裸机引擎' : '待初始化'}
                        </button>
                      ) : (
                        <div className="text-[11px] text-slate-400 mt-0.5">未执行体检</div>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-medium text-slate-800 tabular-nums">
                        {n.gpuCount} × {n.gpuModel.replace('NVIDIA ', '')}
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${vramPct > 85 ? 'bg-amber-500' : 'bg-blue-600'}`}
                            style={{ width: `${vramPct}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {n.vramUsedGb}/{n.vramTotalGb}GB · {n.gpuUsed}/{n.gpuCount}卡
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                      <div className="text-slate-800">
                        {typeof n.diskFreeGb === 'number'
                          ? `余 ${n.diskFreeGb}/${n.diskTotalGb || '-'}GB`
                          : '待体检'}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                        {n.cachedModels?.length || 0} 缓存权重
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_META[n.status].cls}`}>
                        {STATUS_META[n.status].label}
                      </span>
                      <div className="font-mono text-[11px] text-slate-400 mt-0.5 tabular-nums">
                        {ROLE_LABEL[n.role]}
                        {n.latencyMs ? ` · ${n.latencyMs}ms` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          disabled={inspectingId === n.id}
                          onClick={() => handleInspect(n)}
                          className="text-blue-600 hover:underline inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <Activity size={13} /> {inspectingId === n.id ? '体检中' : '体检'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openDetail(n, 'overview')}
                          className="text-slate-700 hover:text-blue-600 cursor-pointer"
                        >
                          显卡与环境
                        </button>
                        {onQuickDeployFromNode && (n.status === 'online' || n.status === 'busy') && (
                          <button
                            type="button"
                            onClick={() => onQuickDeployFromNode({ nodeId: n.id })}
                            className="text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Rocket size={12} /> 部署
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(n)}
                          className="text-slate-500 hover:text-slate-900 cursor-pointer"
                          aria-label={`编辑节点 ${n.name}`}
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(n)}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label={`删除节点 ${n.name}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    暂无匹配的 Linux GPU 服务器，请点击右上角「接入 Linux GPU 服务器」
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 接入 / 编辑 Linux GPU 服务器抽屉 */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end">
          <form onSubmit={handleSave} className="bg-white w-full max-w-xl h-full flex flex-col shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <Server size={16} className="text-blue-600" />
                <span>{editingNode ? `编辑节点 · ${editingNode.name}` : '接入云端 Linux GPU 服务器'}</span>
              </div>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setDrawerOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {/* 接入模式选择 */}
              <div>
                <label className="block font-medium text-slate-700 mb-1.5">服务器接入方式</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, connectionMode: 'ssh' }))}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      form.connectionMode === 'ssh'
                        ? 'border-blue-500 bg-blue-50/50 text-slate-900'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <KeyRound size={13} className="text-blue-600" /> SSH 直连托管
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      填写公网/VPC IP 与 SSH 私钥或密码，平台直接远程体检并下发模型部署
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, connectionMode: 'agent' }))}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      form.connectionMode === 'agent'
                        ? 'border-blue-500 bg-blue-50/50 text-slate-900'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <Terminal size={13} className="text-emerald-600" /> Agent 脚本接入
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      适用于无公网 SSH 入口的内网/NAT 机器，在目标机执行一条 curl 命令完成上报
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">服务器别名 *</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="如 gpu-aliyun-a100-01"
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">所在云商 / 机房区域</label>
                  <input
                    value={form.region}
                    onChange={(e) => setForm({ ...form, region: e.target.value })}
                    placeholder="如 阿里云-华东杭州 / AutoDL"
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">服务器 IP / 域名 *</label>
                  <input
                    required
                    value={form.host}
                    onChange={(e) => setForm({ ...form, host: e.target.value })}
                    placeholder="如 47.98.xx.xx 或 region-3.autodl.pro"
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">SSH 端口</label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={form.sshPort}
                    onChange={(e) => setForm({ ...form, sshPort: Number(e.target.value) })}
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {form.connectionMode === 'ssh' && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-800 inline-flex items-center gap-1.5">
                      <Shield size={13} className="text-blue-600" /> SSH 登录认证（明文仅存服务端独立密钥库）
                    </span>
                    {form.hasSshCredential && (
                      <span className="font-mono text-[11px] text-emerald-700">已托管：{form.sshCredentialMasked}</span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-600 mb-1">SSH 登录用户名</label>
                      <input
                        value={form.sshUser}
                        onChange={(e) => setForm({ ...form, sshUser: e.target.value })}
                        placeholder="root 或 ubuntu"
                        className="w-full h-9 px-3 font-mono bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">认证方式</label>
                      <GlassSelect
                        value={form.sshAuthType}
                        onChange={(e) => setForm({ ...form, sshAuthType: e.target.value as 'private_key' | 'password' })}
                        className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg"
                      >
                        <option value="private_key">SSH 私钥 (推荐)</option>
                        <option value="password">SSH 登录密码</option>
                      </GlassSelect>
                    </div>
                  </div>

                  {form.sshAuthType === 'private_key' ? (
                    <>
                      <div>
                        <label className="block text-slate-600 mb-1">
                          SSH 私钥内容 (PEM / OpenSSH){form.hasSshCredential ? '（留空保持现有私钥不变）' : ' *'}
                        </label>
                        <textarea
                          rows={4}
                          value={form.rawPrivateKey}
                          onChange={(e) => setForm({ ...form, rawPrivateKey: e.target.value })}
                          placeholder="-----BEGIN OPENSSH PRIVATE KEY-----&#10;...&#10;-----END OPENSSH PRIVATE KEY-----"
                          className="w-full p-2.5 font-mono text-[11px] bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1">私钥保护口令 Passphrase（无口令可留空）</label>
                        <input
                          type="password"
                          value={form.rawPassphrase}
                          onChange={(e) => setForm({ ...form, rawPassphrase: e.target.value })}
                          className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                    </>
                  ) : (
                    <div>
                      <label className="block text-slate-600 mb-1">
                        SSH 登录密码{form.hasSshCredential ? '（留空保持原密码不变）' : ' *'}
                      </label>
                      <input
                        type="password"
                        value={form.rawPassword}
                        onChange={(e) => setForm({ ...form, rawPassword: e.target.value })}
                        placeholder="输入目标 Linux 服务器 SSH 密码"
                        className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">节点业务角色</label>
                  <GlassSelect
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as ComputeNode['role'] })}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="inference">推理专用</option>
                    <option value="hybrid">训推一体</option>
                    <option value="training">训练专用</option>
                  </GlassSelect>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">推荐运行环境</label>
                  <GlassSelect
                    value={form.runtime}
                    onChange={(e) => setForm({ ...form, runtime: e.target.value as ComputeNode['runtime'] })}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="Docker + NCCL">Docker + NVIDIA Runtime</option>
                    <option value="Linux Bare-Metal (Conda/Systemd)">裸机 Conda / Systemd</option>
                    <option value="Kubernetes + GPU Operator">Kubernetes + GPU Operator</option>
                    <option value="Slurm">Slurm 集群</option>
                  </GlassSelect>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">模型权重缓存目录</label>
                  <input
                    value={form.modelCacheDir}
                    onChange={(e) => setForm({ ...form, modelCacheDir: e.target.value })}
                    placeholder="/data/models"
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">节点标签（逗号分隔）</label>
                  <input
                    value={form.tagsText}
                    onChange={(e) => setForm({ ...form, tagsText: e.target.value })}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {form.connectionMode === 'ssh' && (
                <label className="flex items-center gap-2 text-slate-700 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.autoInspectAfterSave}
                    onChange={(e) => setForm({ ...form, autoInspectAfterSave: e.target.checked })}
                    className="rounded border-slate-300"
                  />
                  <span>保存后立即通过 SSH 自动探测显卡型号、显存、CUDA、Docker 与磁盘剩余空间</span>
                </label>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {saving ? '保存中...' : form.connectionMode === 'agent' && !editingNode ? '登记并获取 Agent 脚本' : '保存服务器'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 节点详情 / 环境初始化 / Agent 接入抽屉 */}
      {detailNode && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full flex flex-col shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Cpu size={16} className="text-blue-600" />
                  <span className="font-semibold text-slate-900">{detailNode.name}</span>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_META[detailNode.status].cls}`}>
                    {STATUS_META[detailNode.status].label}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                  {detailNode.sshUser || 'root'}@{detailNode.host}:{detailNode.sshPort} · {detailNode.osVersion || 'Linux GPU Server'}
                </div>
              </div>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setDetailNodeId(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="px-6 border-b border-slate-200 flex items-center gap-5 text-xs">
              {(
                [
                  { id: 'overview', label: '显卡与环境体检' },
                  { id: 'bootstrap', label: '一键环境初始化' },
                  { id: 'agent', label: 'Agent 一键接入' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSwitchDetailTab(t.id)}
                  className={`py-3 border-b-2 font-medium transition-colors cursor-pointer ${
                    detailTab === t.id
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {detailTab === 'overview' && (
                <>
                  {/* 环境体检 8 项核查 */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-semibold text-slate-900">部署前置环境体检</span>
                      <button
                        type="button"
                        disabled={inspectingId === detailNode.id}
                        onClick={() => handleInspect(detailNode)}
                        className="text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Activity size={12} /> {inspectingId === detailNode.id ? '采集中...' : '重新执行体检'}
                      </button>
                    </div>
                    {detailNode.envChecks ? (
                      <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                        <div className="px-3.5 py-2.5 bg-slate-50 text-slate-700 font-medium">
                          {detailNode.envChecks.summary || '已完成体检'}
                        </div>
                        <div className="p-3.5 grid grid-cols-2 gap-2.5">
                          {[
                            { label: 'SSH / Agent 连通性', ok: detailNode.envChecks.sshReachable },
                            { label: `NVIDIA 驱动 (${detailNode.driverVersion || '未检测'})`, ok: detailNode.envChecks.nvidiaDriverOk },
                            { label: `CUDA 运行时 (${detailNode.cudaVersion || '未检测'})`, ok: detailNode.envChecks.cudaOk },
                            { label: `Docker 引擎 (${detailNode.dockerVersion || '未安装'})`, ok: detailNode.envChecks.dockerOk },
                            { label: 'nvidia-container-runtime', ok: detailNode.envChecks.nvidiaContainerRuntimeOk },
                            { label: '裸机 Python / vLLM 环境', ok: detailNode.envChecks.vllmOrPythonOk },
                            { label: `磁盘余量 (${detailNode.diskFreeGb ?? '-'} GB)`, ok: detailNode.envChecks.diskSpaceOk },
                            { label: `模型目录可写 (${detailNode.modelCacheDir || '/data/models'})`, ok: detailNode.envChecks.modelDirWritable },
                          ].map((item) => (
                            <div key={item.label} className="flex items-center gap-1.5 text-slate-700">
                              {item.ok ? (
                                <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                              ) : (
                                <AlertTriangle size={14} className="text-amber-500 shrink-0" />
                              )}
                              <span className="truncate">{item.label}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 border border-dashed border-slate-200 rounded-lg text-slate-500 text-center">
                        该节点尚未采集环境信息，请点击上方「重新执行体检」
                      </div>
                    )}
                  </div>

                  {/* 每卡 GPU 状态 */}
                  <div>
                    <div className="font-semibold text-slate-900 mb-2">
                      GPU 显卡实时明细（{detailNode.gpuCount} 卡 · 显存 {detailNode.vramUsedGb}/{detailNode.vramTotalGb} GB）
                    </div>
                    {detailNode.gpuCards && detailNode.gpuCards.length > 0 ? (
                      <div className="grid grid-cols-2 gap-2.5">
                        {detailNode.gpuCards.map((card) => {
                          const pct = card.vramTotalGb > 0 ? Math.round((card.vramUsedGb / card.vramTotalGb) * 100) : 0;
                          return (
                            <div key={card.index} className="p-3 border border-slate-200 rounded-lg">
                              <div className="flex items-center justify-between">
                                <span className="font-mono font-semibold text-slate-900">GPU #{card.index}</span>
                                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  利用率 {card.utilPct}%{card.temperatureC ? ` · ${card.temperatureC}°C` : ''}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600 truncate mt-0.5">{card.name}</div>
                              <div className="mt-2 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full ${pct > 85 ? 'bg-amber-500' : 'bg-blue-600'}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <div className="flex items-center justify-between mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                                <span>{card.vramUsedGb}/{card.vramTotalGb} GB</span>
                                <span className="truncate max-w-[120px]">{card.allocatedTo || '空闲可用'}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-slate-400">执行 SSH 体检或 Agent 上报后自动填充每卡显存与温度数据</div>
                    )}
                  </div>

                  {/* 本地已缓存模型权重 */}
                  <div>
                    <div className="font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
                      <HardDrive size={13} className="text-slate-500" />
                      本地已缓存权重目录（{detailNode.modelCacheDir || '/data/models'}）
                    </div>
                    {detailNode.cachedModels && detailNode.cachedModels.length > 0 ? (
                      <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                        {detailNode.cachedModels.map((m) => (
                          <div key={m.path} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="font-medium text-slate-800 truncate">{m.name}</div>
                              <div className="font-mono text-[11px] text-slate-500 truncate">{m.path}</div>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <span className="font-mono text-[11px] text-slate-600 tabular-nums">{m.sizeGb} GB</span>
                              {onQuickDeployFromNode && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailNodeId(null);
                                    onQuickDeployFromNode({
                                      nodeId: detailNode.id,
                                      localModelPath: m.path,
                                      modelName: m.name,
                                    });
                                  }}
                                  className="text-blue-600 hover:underline font-medium cursor-pointer"
                                >
                                  直接部署此权重
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-3 border border-slate-200 rounded-lg text-slate-400">
                        暂未发现本地权重，部署模型时可从 ModelScope 魔搭或 HF-Mirror 自动拉取至此目录
                      </div>
                    )}
                  </div>
                </>
              )}

              {detailTab === 'bootstrap' && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                    若目标云端 Linux GPU 服务器尚未安装 Docker、NVIDIA Container Toolkit 或 ModelScope/HuggingFace 下载工具，可复制下方脚本手动执行，或直接通过 SSH 远端下发初始化。
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-800">标准环境初始化脚本</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (bootstrapData?.script) {
                            void navigator.clipboard.writeText(bootstrapData.script);
                            toast.success('已复制初始化脚本');
                          }
                        }}
                        className="px-3 py-1.5 border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy size={12} /> 复制脚本
                      </button>
                      {!detailNode.isDemoNode && detailNode.connectionMode !== 'agent' && (
                        <button
                          type="button"
                          disabled={bootstrapping}
                          onClick={handleRunRemoteBootstrap}
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <Wrench size={12} /> {bootstrapping ? '远端执行中...' : '通过 SSH 远端执行'}
                        </button>
                      )}
                    </div>
                  </div>
                  <pre className="p-3.5 rounded-lg bg-[#0F172A] text-slate-100 font-mono text-[11px] leading-relaxed overflow-auto max-h-72 whitespace-pre-wrap break-all">
                    {bootstrapData?.script || '正在生成脚本...'}
                  </pre>
                  {(bootstrapData?.stdout || bootstrapData?.stderr) && (
                    <div>
                      <div className="font-medium text-slate-800 mb-1">远端执行输出</div>
                      <pre className="p-3 rounded-lg bg-slate-950 text-emerald-300 font-mono text-[11px] overflow-auto max-h-48 whitespace-pre-wrap break-all">
                        {[bootstrapData.stdout, bootstrapData.stderr].filter(Boolean).join('\n')}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {detailTab === 'agent' && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                    对于没有公网 SSH 端口或处于企业内网/NAT 后的 Linux GPU 服务器，登录该服务器终端后执行下方一键命令，即可将显卡、显存、CUDA 与磁盘状态主动上报至平台（节点令牌：{agentScriptData?.tokenMasked || detailNode.apiTokenMasked}）。
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-medium text-slate-800">一键上报命令</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (agentScriptData?.oneLiner) {
                            void navigator.clipboard.writeText(agentScriptData.oneLiner);
                            toast.success('已复制一键接入命令');
                          }
                        }}
                        className="text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy size={12} /> 复制命令
                      </button>
                    </div>
                    <pre className="p-3 rounded-lg bg-[#0F172A] text-emerald-300 font-mono text-[11px] whitespace-pre-wrap break-all">
                      {agentScriptData?.oneLiner || '正在生成...'}
                    </pre>
                  </div>
                  <div>
                    <div className="font-medium text-slate-800 mb-1.5">完整 Agent 上报脚本预览</div>
                    <pre className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 font-mono text-[11px] overflow-auto max-h-72 whitespace-pre-wrap break-all">
                      {agentScriptData?.script || '正在加载脚本...'}
                    </pre>
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="text-[11px] text-slate-500">最近体检：{detailNode.envChecks?.lastCheckedAt || '尚未体检'}</span>
              <div className="flex items-center gap-2">
                {onQuickDeployFromNode && (detailNode.status === 'online' || detailNode.status === 'busy') && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = detailNode.id;
                      setDetailNodeId(null);
                      onQuickDeployFromNode({ nodeId: id });
                    }}
                    className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Rocket size={13} /> 在此服务器部署模型
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailNodeId(null)}
                  className="px-4 py-1.5 bg-white border border-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                >
                  关闭
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="移除算力节点"
        description={`确定移除服务器「${deleteTarget?.name || ''}」(${deleteTarget?.host || ''}) 吗？请先确认该节点上已无运行中的线上推理服务。`}
        confirmLabel="确认移除"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteComputeNode(deleteTarget.id);
            toast.success(`已移除节点「${deleteTarget.name}」`);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
