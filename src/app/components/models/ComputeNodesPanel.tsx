import React, { useMemo, useState } from 'react';
import { Plus, Activity, Edit2, Trash2, X, Server, Cpu } from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../../store/platformStore';
import type { ComputeNode } from '../../types/platform';
import { probeComputeNode, saveComputeNodeSecret } from '../../services/dataAdapter';
import { ConfirmModal } from '../platform/ConfirmModal';

const ROLE_LABEL: Record<ComputeNode['role'], string> = {
  training: '训练专用',
  inference: '推理专用',
  hybrid: '训推一体',
};

const STATUS_META: Record<ComputeNode['status'], { label: string; cls: string }> = {
  online: { label: '在线就绪', cls: 'bg-[#ECFDF5] text-[#059669]' },
  busy: { label: '高载运行', cls: 'bg-[#EFF6FF] text-[#2563EB]' },
  maintenance: { label: '维护中', cls: 'bg-[#FFFBEB] text-[#B45309]' },
  offline: { label: '离线', cls: 'bg-[#FEF2F2] text-[#DC2626]' },
};

interface NodeFormState {
  name: string;
  host: string;
  sshPort: number;
  region: string;
  role: ComputeNode['role'];
  gpuModel: string;
  gpuCount: number;
  gpuUsed: number;
  vramTotalGb: number;
  vramUsedGb: number;
  gpuUtilPct: number;
  cpuCores: number;
  ramTotalGb: number;
  interconnect: string;
  runtime: ComputeNode['runtime'];
  agentEndpoint: string;
  rawApiToken: string;
  apiTokenMasked: string;
  hasApiToken: boolean;
  status: ComputeNode['status'];
  tagsText: string;
}

const DEFAULT_NODE_FORM: NodeFormState = {
  name: '',
  host: '10.20.4.15',
  sshPort: 22,
  region: '华东-杭州 IDC-A区',
  role: 'hybrid',
  gpuModel: 'NVIDIA H100 80GB SXM5',
  gpuCount: 8,
  gpuUsed: 0,
  vramTotalGb: 640,
  vramUsedGb: 0,
  gpuUtilPct: 12,
  cpuCores: 128,
  ramTotalGb: 1024,
  interconnect: 'NVLink 900GB/s + 400GbE IB RDMA',
  runtime: 'Kubernetes + GPU Operator',
  agentEndpoint: 'https://10.20.4.15:8443/agent/v1',
  rawApiToken: '',
  apiTokenMasked: '',
  hasApiToken: false,
  status: 'online',
  tagsText: 'H100, RDMA',
};

export function ComputeNodesPanel() {
  const { db, runtimeMode, upsertComputeNode, deleteComputeNode, refreshFromServer } = usePlatform();
  const nodes = db.computeNodes || [];

  const [roleFilter, setRoleFilter] = useState<'' | ComputeNode['role']>('');
  const [probingId, setProbingId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<NodeFormState>(DEFAULT_NODE_FORM);
  const [deleteTarget, setDeleteTarget] = useState<ComputeNode | null>(null);

  const filtered = useMemo(
    () => nodes.filter((n) => (!roleFilter ? true : n.role === roleFilter)),
    [nodes, roleFilter]
  );

  const summary = useMemo(() => {
    const online = nodes.filter((n) => n.status === 'online' || n.status === 'busy').length;
    const gpuTotal = nodes.reduce((s, n) => s + n.gpuCount, 0);
    const gpuUsed = nodes.reduce((s, n) => s + n.gpuUsed, 0);
    const vramTotal = nodes.reduce((s, n) => s + n.vramTotalGb, 0);
    const vramUsed = nodes.reduce((s, n) => s + n.vramUsedGb, 0);
    const avgUtil = nodes.length > 0 ? Math.round(nodes.reduce((s, n) => s + n.gpuUtilPct, 0) / nodes.length) : 0;
    return { online, total: nodes.length, gpuTotal, gpuUsed, vramTotal, vramUsed, avgUtil };
  }, [nodes]);

  const openCreate = () => {
    setEditingId(null);
    setForm(DEFAULT_NODE_FORM);
    setDrawerOpen(true);
  };

  const openEdit = (n: ComputeNode) => {
    setEditingId(n.id);
    setForm({
      name: n.name,
      host: n.host,
      sshPort: n.sshPort,
      region: n.region,
      role: n.role,
      gpuModel: n.gpuModel,
      gpuCount: n.gpuCount,
      gpuUsed: n.gpuUsed,
      vramTotalGb: n.vramTotalGb,
      vramUsedGb: n.vramUsedGb,
      gpuUtilPct: n.gpuUtilPct,
      cpuCores: n.cpuCores,
      ramTotalGb: n.ramTotalGb,
      interconnect: n.interconnect,
      runtime: n.runtime,
      agentEndpoint: n.agentEndpoint,
      rawApiToken: '',
      apiTokenMasked: n.apiTokenMasked,
      hasApiToken: n.hasApiToken,
      status: n.status,
      tagsText: n.tags.join(', '),
    });
    setDrawerOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.host.trim()) {
      toast.error('请填写节点主机名与内网 IP / 域名');
      return;
    }
    if (!/^https?:\/\/.+/.test(form.agentEndpoint.trim())) {
      toast.error('Agent 管理接口需以 http:// 或 https:// 开头');
      return;
    }
    const mask = (raw: string, fallback: string) => {
      const c = raw.trim();
      if (!c) return fallback || '未配置令牌';
      if (c.length <= 8) return '••••••••';
      return `${c.slice(0, 4)}••••••••${c.slice(-4)}`;
    };

    const targetId = editingId || `node_${Date.now().toString().slice(-6)}`;
    upsertComputeNode({
      id: targetId,
      name: form.name.trim(),
      host: form.host.trim(),
      sshPort: Number(form.sshPort) || 22,
      region: form.region.trim() || '默认机房',
      role: form.role,
      gpuModel: form.gpuModel.trim(),
      gpuCount: Math.max(1, Number(form.gpuCount) || 1),
      gpuUsed: Math.min(Math.max(0, Number(form.gpuUsed) || 0), Math.max(1, Number(form.gpuCount) || 1)),
      vramTotalGb: Math.max(16, Number(form.vramTotalGb) || 80),
      vramUsedGb: Math.max(0, Number(form.vramUsedGb) || 0),
      gpuUtilPct: Math.min(100, Math.max(0, Number(form.gpuUtilPct) || 0)),
      cpuCores: Math.max(4, Number(form.cpuCores) || 32),
      ramTotalGb: Math.max(16, Number(form.ramTotalGb) || 256),
      interconnect: form.interconnect.trim() || 'PCIe Gen4',
      runtime: form.runtime,
      agentEndpoint: form.agentEndpoint.trim(),
      apiTokenMasked: mask(form.rawApiToken, form.apiTokenMasked),
      hasApiToken: Boolean(form.rawApiToken.trim() || form.hasApiToken),
      status: form.status,
      tags: form.tagsText
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean),
    });

    if (form.rawApiToken.trim()) {
      setTimeout(() => {
        void saveComputeNodeSecret(runtimeMode, targetId, form.rawApiToken.trim());
      }, 250);
    }

    setDrawerOpen(false);
    toast.success(editingId ? '物理机节点配置已更新' : '物理机节点已纳管');
  };

  const handleProbe = async (node: ComputeNode) => {
    setProbingId(node.id);
    try {
      const res = await probeComputeNode(runtimeMode, node.id);
      if (runtimeMode === 'fullstack') {
        await refreshFromServer();
      } else {
        upsertComputeNode({
          ...node,
          latencyMs: res.latencyMs,
          lastHeartbeatAt: res.checkedAt,
        });
      }
      toast.success(res.message);
    } catch {
      toast.error('节点 Agent 探活失败');
    } finally {
      setProbingId(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* 顶部工具与资源水位 */}
      <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-5 text-xs">
          <div className="flex items-center gap-2">
            <Server size={14} className="text-blue-600" />
            <span className="text-slate-500">在线节点</span>
            <span className="font-semibold text-slate-900 tabular-nums">
              {summary.online} / {summary.total}
            </span>
          </div>
          <div className="flex items-center gap-2 border-l border-slate-200 pl-5">
            <Cpu size={14} className="text-slate-500" />
            <span className="text-slate-500">GPU 分配</span>
            <span className="font-semibold text-slate-900 tabular-nums">
              {summary.gpuUsed} / {summary.gpuTotal} 卡
            </span>
          </div>
          <div className="flex items-center gap-2 border-l border-slate-200 pl-5">
            <span className="text-slate-500">显存占用</span>
            <span className="font-semibold text-slate-900 tabular-nums">
              {summary.vramUsed} / {summary.vramTotal} GB
            </span>
          </div>
          <div className="flex items-center gap-2 border-l border-slate-200 pl-5">
            <span className="text-slate-500">集群平均利用率</span>
            <span className="font-semibold text-blue-600 tabular-nums">{summary.avgUtil}%</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as '' | ComputeNode['role'])}
            className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700"
          >
            <option value="">全部节点角色</option>
            <option value="hybrid">训推一体</option>
            <option value="training">训练专用</option>
            <option value="inference">推理专用</option>
          </select>
          <button
            type="button"
            onClick={openCreate}
            className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={14} /> 接入物理机节点
          </button>
        </div>
      </div>

      {/* 节点列表 */}
      <div className="flex-1 overflow-auto">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 sticky top-0 z-10">
            <tr>
              <th className="px-5 py-3 text-left font-medium text-slate-500">节点主机 / IP</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">机房与角色</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">GPU 规格与分配</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">显存 / 利用率</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">互联与调度运行时</th>
              <th className="px-4 py-3 text-left font-medium text-slate-500">Agent API / 状态</th>
              <th className="px-5 py-3 text-left font-medium text-slate-500">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {filtered.map((n) => {
              const vramPct = Math.round((n.vramUsedGb / Math.max(1, n.vramTotalGb)) * 100);
              return (
                <tr key={n.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <div className="font-mono font-semibold text-slate-900">{n.name}</div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {n.host}:{n.sshPort} · {n.cpuCores}C / {n.ramTotalGb}GB
                    </div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="text-slate-800">{n.region}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{ROLE_LABEL[n.role]}</div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="font-medium text-slate-900">{n.gpuModel}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      已分配 {n.gpuUsed} / {n.gpuCount} 卡
                    </div>
                  </td>
                  <td className="px-4 py-3.5 min-w-[160px]">
                    <div className="flex justify-between text-[11px] text-slate-600 tabular-nums mb-1">
                      <span>显存 {n.vramUsedGb}/{n.vramTotalGb}GB</span>
                      <span>GPU {n.gpuUtilPct}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${vramPct > 85 ? 'bg-amber-500' : 'bg-blue-600'}`}
                        style={{ width: `${Math.min(100, vramPct)}%` }}
                      />
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="text-slate-800">{n.runtime}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{n.interconnect}</div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_META[n.status].cls}`}>
                        {STATUS_META[n.status].label}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {n.latencyMs ?? '--'}ms
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 mt-0.5 max-w-[200px] truncate" title={n.agentEndpoint}>
                      {n.agentEndpoint}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={probingId === n.id}
                        onClick={() => handleProbe(n)}
                        className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Activity size={13} /> {probingId === n.id ? '探活中...' : '探活'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(n)}
                        className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit2 size={13} /> 编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(n)}
                        className="text-slate-500 hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={13} /> 下线
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 接入/编辑物理机抽屉 */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setDrawerOpen(false)} />
          <form
            onSubmit={handleSave}
            className="relative w-full max-w-[540px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingId ? `编辑物理机节点 · ${form.name}` : '接入物理机 / GPU 集群节点'}
              </h3>
              <button type="button" onClick={() => setDrawerOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    <span className="text-red-500 mr-1">*</span>节点主机名
                  </label>
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="gpu-hz-h100-worker-04"
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    <span className="text-red-500 mr-1">*</span>内网 IP / 域名
                  </label>
                  <input
                    value={form.host}
                    onChange={(e) => setForm({ ...form, host: e.target.value })}
                    placeholder="10.20.4.15"
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">SSH 端口</label>
                  <input
                    type="number"
                    value={form.sshPort}
                    onChange={(e) => setForm({ ...form, sshPort: Number(e.target.value) })}
                    className="w-full h-9 px-3 font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">所属机房区域</label>
                  <input
                    value={form.region}
                    onChange={(e) => setForm({ ...form, region: e.target.value })}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">节点角色</label>
                  <select
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as ComputeNode['role'] })}
                    className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="hybrid">训推一体</option>
                    <option value="training">训练专用</option>
                    <option value="inference">推理专用</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">GPU 型号</label>
                  <input
                    value={form.gpuModel}
                    onChange={(e) => setForm({ ...form, gpuModel: e.target.value })}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">GPU 卡数</label>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    value={form.gpuCount}
                    onChange={(e) => setForm({ ...form, gpuCount: Number(e.target.value) })}
                    className="w-full h-9 px-3 font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">总显存 (GB)</label>
                  <input
                    type="number"
                    value={form.vramTotalGb}
                    onChange={(e) => setForm({ ...form, vramTotalGb: Number(e.target.value) })}
                    className="w-full h-9 px-3 font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">CPU 核数</label>
                  <input
                    type="number"
                    value={form.cpuCores}
                    onChange={(e) => setForm({ ...form, cpuCores: Number(e.target.value) })}
                    className="w-full h-9 px-3 font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">内存 (GB)</label>
                  <input
                    type="number"
                    value={form.ramTotalGb}
                    onChange={(e) => setForm({ ...form, ramTotalGb: Number(e.target.value) })}
                    className="w-full h-9 px-3 font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">集群调度运行时</label>
                  <select
                    value={form.runtime}
                    onChange={(e) => setForm({ ...form, runtime: e.target.value as ComputeNode['runtime'] })}
                    className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="Kubernetes + GPU Operator">Kubernetes + GPU Operator</option>
                    <option value="Docker + NCCL">Docker + NCCL</option>
                    <option value="Slurm">Slurm</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">卡间与多机互联网络</label>
                  <input
                    value={form.interconnect}
                    onChange={(e) => setForm({ ...form, interconnect: e.target.value })}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  <span className="text-red-500 mr-1">*</span>节点 Agent 管理 API 地址
                </label>
                <input
                  value={form.agentEndpoint}
                  onChange={(e) => setForm({ ...form, agentEndpoint: e.target.value })}
                  placeholder="https://10.20.4.15:8443/agent/v1"
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Agent 鉴权 Token（仅服务端安全存储）</label>
                <input
                  type="password"
                  value={form.rawApiToken}
                  onChange={(e) => setForm({ ...form, rawApiToken: e.target.value })}
                  placeholder={form.hasApiToken ? `当前已保存：${form.apiTokenMasked}（留空则保持不变）` : '输入节点 Agent Bearer Token'}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
                />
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
                保存节点配置
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="确认下线物理机节点"
        description={`确定将物理机节点「${deleteTarget?.name || ''}」从算力集群中移除吗？`}
        confirmLabel="确认下线"
        danger
        onConfirm={() => {
          if (deleteTarget) {
            deleteComputeNode(deleteTarget.id);
            toast.success('节点已下线移除');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
