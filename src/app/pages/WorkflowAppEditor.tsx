import { useState, useCallback, useRef } from 'react';
import {
  Node,
  Edge,
  OnNodesChange,
  OnEdgesChange,
  OnConnect,
  addEdge,
  applyNodeChanges,
  applyEdgeChanges,
} from '@xyflow/react';
import {
  Save,
  Play,
  Download,
  Upload,
  Settings as SettingsIcon,
  Workflow,
  Info,
  History,
  Briefcase,
  Edit2,
  Check,
  X as XIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { WorkflowCanvas } from '../components/workflow/WorkflowCanvas';
import { PlatformNodePanel, PlatformNodeType } from '../components/workflow/PlatformNodePanel';
import { PlatformNodeConfigPanel } from '../components/workflow/PlatformNodeConfigPanel';
import { ExecutionHistoryList, ExecutionRecord } from '../components/workflow/ExecutionHistoryList';
import { ExecutionDetailsDialog } from '../components/workflow/ExecutionDetailsDialog';
import { PLATFORM_AI_CAPABILITIES, PLATFORM_APPS, PLATFORM_BUSINESS_LINES } from '../data/platform';
import { GlassSelect } from '../components/obsidian/GlassSelect';

export interface WorkflowAppMeta {
  id: string;
  name: string;
  desc?: string;
  status?: string;
  updateTime?: string;
}

interface WorkflowAppEditorProps {
  app: WorkflowAppMeta;
  onBack: () => void;
  onSave?: (status?: 'published' | 'unpublished') => void;
}

const CATEGORY_BORDER: Record<string, string> = {
  trigger: '#22c55e',
  ai: '#3b82f6',
  tool: '#a855f7',
  logic: '#eab308',
  data: '#06b6d4',
  'platform-ai': '#3b82f6',
  'platform-app': '#6366f1',
};

const initialNodes: Node[] = [
  {
    id: 'n1',
    type: 'default',
    position: { x: 250, y: 80 },
    data: { label: '手动触发', nodeType: '手动触发', category: 'trigger' },
    style: { background: '#0a0a0a', border: `2px solid ${CATEGORY_BORDER.trigger}`, borderRadius: 8, color: '#fff', padding: 10 },
  },
];

const MOCK_EXECUTIONS: ExecutionRecord[] = [
  {
    id: 'exec-001',
    startTime: new Date(Date.now() - 3600000),
    endTime: new Date(Date.now() - 3550000),
    status: 'success',
    triggerType: 'manual',
    duration: 5230,
  },
];

export function WorkflowAppEditor({ app, onBack, onSave }: WorkflowAppEditorProps) {
  const [activeTab, setActiveTab] = useState<'editor' | 'info' | 'business' | 'history'>('editor');
  const [nodes, setNodes] = useState<Node[]>(initialNodes);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const reactFlowWrapper = useRef<HTMLDivElement>(null);

  // 应用元信息表单
  const [appInfo, setAppInfo] = useState({
    name: app.name,
    desc: app.desc || '',
    iconUrl: '',
    errorHandling: 'stop' as 'stop' | 'continue' | 'retry',
    maxRetries: 3,
    timeout: 300,
  });
  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState(appInfo.name);

  // 业务线授权
  const [authorizedBizLines, setAuthorizedBizLines] = useState<string[]>(['b_001', 'b_002']);

  // 执行历史
  const [executions] = useState<ExecutionRecord[]>(MOCK_EXECUTIONS);
  const [selectedExecution, setSelectedExecution] = useState<any>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  const onNodesChange: OnNodesChange<Node> = useCallback(
    (changes) => setNodes((nds) => applyNodeChanges(changes, nds)),
    []
  );
  const onEdgesChange: OnEdgesChange<Edge> = useCallback(
    (changes) => setEdges((eds) => applyEdgeChanges(changes, eds)),
    []
  );
  const onConnect: OnConnect = useCallback(
    (connection) => setEdges((eds) => addEdge(connection, eds)),
    []
  );
  const onNodeClick = useCallback((_e: React.MouseEvent, node: Node) => setSelectedNode(node), []);
  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    if (!reactFlowWrapper.current) return;
    const raw = event.dataTransfer.getData('application/reactflow');
    if (!raw) return;
    const nt: PlatformNodeType = JSON.parse(raw);
    const bounds = reactFlowWrapper.current.getBoundingClientRect();
    const position = { x: event.clientX - bounds.left - 75, y: event.clientY - bounds.top - 25 };

    const baseData: any = {
      label: nt.label,
      nodeType: nt.label,
      category: nt.category,
    };
    if (nt.category === 'platform-ai') {
      baseData.capabilityId = nt.capabilityId;
      const cap = PLATFORM_AI_CAPABILITIES.find((c) => c.id === nt.capabilityId);
      if (cap) baseData.label = `AI · ${cap.name}`;
    }
    if (nt.category === 'platform-app') {
      baseData.appId = nt.appId;
      baseData.appType = nt.appType;
      baseData.syncWait = true;
      const a = PLATFORM_APPS.find((x) => x.id === nt.appId);
      if (a) baseData.label = `调用：${a.name}`;
    }

    const newNode: Node = {
      id: `${nt.id}-${Date.now()}`,
      type: 'default',
      position,
      data: baseData,
      style: {
        background: '#0a0a0a',
        border: `2px solid ${CATEGORY_BORDER[nt.category] || '#6b7280'}`,
        borderRadius: 8,
        color: '#fff',
        padding: 10,
      },
    };
    setNodes((nds) => nds.concat(newNode));
    toast.success(`已添加节点：${baseData.label}`);
  }, []);

  const handleNodeUpdate = useCallback((nodeId: string, data: any) => {
    setNodes((nds) => nds.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...data } } : n)));
    setSelectedNode((sel) => (sel && sel.id === nodeId ? { ...sel, data: { ...sel.data, ...data } } : sel));
  }, []);
  const handleNodeDelete = useCallback((nodeId: string) => {
    setNodes((nds) => nds.filter((n) => n.id !== nodeId));
    setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
    setSelectedNode(null);
    toast.success('节点已删除');
  }, []);
  const handleNodeDuplicate = useCallback(
    (nodeId: string) => {
      const node = nodes.find((n) => n.id === nodeId);
      if (!node) return;
      const copy: Node = {
        ...node,
        id: `${node.id}-copy-${Date.now()}`,
        position: { x: node.position.x + 50, y: node.position.y + 50 },
        data: { ...node.data, label: `${(node.data as any).label} (副本)` },
      };
      setNodes((nds) => [...nds, copy]);
      toast.success('节点已复制');
    },
    [nodes]
  );

  const handleSave = (status?: 'published' | 'unpublished') => {
    toast.success(status === 'published' ? '已保存并上架' : status === 'unpublished' ? '已保存并下架' : '已保存');
    onSave?.(status);
  };
  const handleRun = () => toast.info('开始试运行工作流...');
  const handleExport = () => {
    const data = { app: appInfo, nodes, edges, authorizedBizLines };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workflow-${app.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('已导出');
  };
  const handleImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target?.result as string);
          setNodes(data.nodes || []);
          setEdges(data.edges || []);
          if (data.app) setAppInfo({ ...appInfo, ...data.app });
          if (data.authorizedBizLines) setAuthorizedBizLines(data.authorizedBizLines);
          toast.success('已导入');
        } catch {
          toast.error('文件格式错误');
        }
      };
      reader.readAsText(file);
    };
    input.click();
  };

  const handleViewExecDetails = (recordId: string) => {
    const mockDetails = {
      id: recordId,
      status: 'success' as const,
      startTime: new Date(Date.now() - 3600000),
      endTime: new Date(Date.now() - 3550000),
      duration: 5230,
      triggerType: '手动触发',
      nodes: nodes.map((n) => ({
        nodeId: n.id,
        nodeName: (n.data as any).label,
        nodeType: (n.data as any).nodeType,
        status: 'success' as const,
        startTime: new Date(Date.now() - 3600000),
        endTime: new Date(Date.now() - 3598000),
        duration: 120,
        input: {},
        output: {},
      })),
    };
    setSelectedExecution(mockDetails);
    setIsDetailsOpen(true);
  };

  const toggleBizLine = (id: string) => {
    setAuthorizedBizLines((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
      {/* 顶部应用条 */}
      <div className="h-14 px-4 border-b border-gray-200 bg-white flex items-center justify-between shrink-0">
        <div className="flex items-center min-w-0">
          <button onClick={onBack} className="mr-3 p-2 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-gray-800 transition-colors shrink-0">
            ←
          </button>
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-500/25 to-indigo-500/20 border border-purple-400/30 flex items-center justify-center mr-3 text-purple-300 shrink-0">
            <Workflow size={16} />
          </div>
          <div className="min-w-0">
            {editingName ? (
              <div className="flex items-center gap-1">
                <input
                  value={tempName}
                  onChange={(e) => setTempName(e.target.value)}
                  className="text-sm font-bold text-gray-800 border border-blue-400 rounded px-2 py-0.5 outline-none"
                  autoFocus
                />
                <button onClick={() => { setAppInfo({ ...appInfo, name: tempName }); setEditingName(false); }} className="p-1 text-green-600 hover:bg-green-50 rounded">
                  <Check size={14} />
                </button>
                <button onClick={() => { setTempName(appInfo.name); setEditingName(false); }} className="p-1 text-gray-400 hover:bg-gray-100 rounded">
                  <XIcon size={14} />
                </button>
              </div>
            ) : (
              <h2 className="text-sm font-bold text-gray-800 leading-tight flex items-center gap-1">
                {appInfo.name}
                <button onClick={() => { setTempName(appInfo.name); setEditingName(true); }} className="text-gray-400 hover:text-blue-600 p-0.5">
                  <Edit2 size={12} />
                </button>
              </h2>
            )}
            <p className="text-[10px] text-gray-500 font-mono">App ID: {app.id} · 工作流应用</p>
          </div>
        </div>
        <div className="flex items-center space-x-2">
          <button onClick={handleImport} className="px-3 py-1.5 text-xs border border-gray-300 text-gray-700 rounded hover:bg-gray-50 flex items-center gap-1">
            <Upload size={14} /> 导入
          </button>
          <button onClick={handleExport} className="px-3 py-1.5 text-xs border border-gray-300 text-gray-700 rounded hover:bg-gray-50 flex items-center gap-1">
            <Download size={14} /> 导出
          </button>
          <button onClick={handleRun} className="px-3 py-1.5 text-xs border border-gray-300 text-gray-700 rounded hover:bg-gray-50 flex items-center gap-1">
            <Play size={14} /> 试运行
          </button>
          <div className="relative group inline-block">
            <button onClick={() => handleSave()} className="px-4 py-1.5 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700 flex items-center gap-1">
              <Save size={14} /> 保存
            </button>
            <div className="absolute top-full right-0 mt-1 hidden group-hover:block w-36 bg-white rounded-lg shadow-xl border border-gray-100 z-50 overflow-hidden">
              <button onClick={() => handleSave('published')} className="w-full text-left px-4 py-2.5 text-xs text-gray-700 hover:bg-blue-50 hover:text-blue-600 font-medium border-b border-gray-50">
                🚀 保存并上架
              </button>
              <button onClick={() => handleSave('unpublished')} className="w-full text-left px-4 py-2.5 text-xs text-gray-500 hover:bg-gray-50">
                ⬇️ 保存并下架
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-4 border-b border-gray-200 bg-gray-50 flex space-x-1 shrink-0">
        {[
          { id: 'editor', label: '工作流编辑器', icon: <Workflow size={14} /> },
          { id: 'info', label: '应用信息', icon: <Info size={14} /> },
          { id: 'business', label: '业务线授权', icon: <Briefcase size={14} /> },
          { id: 'history', label: '执行记录', icon: <History size={14} /> },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id as any)}
            className={`px-4 py-2.5 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === t.id ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* 内容区 */}
      <div className="flex-1 overflow-hidden min-h-0">
        {activeTab === 'editor' && (
          <div ref={reactFlowWrapper} className="dark h-full w-full bg-[#0a0a0a] flex">
            <div className="w-64 border-r border-white/[0.08] shrink-0">
              <PlatformNodePanel />
            </div>
            <div className="flex-1">
              <WorkflowCanvas
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeClick={onNodeClick}
                onDrop={onDrop}
                onDragOver={onDragOver}
              />
            </div>
            <div className="w-80 border-l border-white/[0.08] shrink-0">
              <PlatformNodeConfigPanel
                selectedNode={selectedNode}
                onNodeUpdate={handleNodeUpdate}
                onNodeDelete={handleNodeDelete}
                onNodeDuplicate={handleNodeDuplicate}
              />
            </div>
          </div>
        )}

        {activeTab === 'info' && (
          <div className="h-full overflow-y-auto p-8 bg-[#f8f9fa]">
            <div className="max-w-3xl mx-auto bg-white rounded-xl border border-gray-200 p-8 space-y-6">
              <div>
                <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-2 border-blue-600 pl-2">基础信息</h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">应用名称</label>
                    <input
                      value={appInfo.name}
                      onChange={(e) => setAppInfo({ ...appInfo, name: e.target.value })}
                      className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">应用描述</label>
                    <textarea
                      rows={3}
                      value={appInfo.desc}
                      onChange={(e) => setAppInfo({ ...appInfo, desc: e.target.value })}
                      className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 resize-none"
                      placeholder="描述这个工作流应用的用途..."
                    />
                  </div>
                </div>
              </div>

              <hr className="border-gray-100" />

              <div>
                <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-2 border-blue-600 pl-2">运行配置</h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">错误处理策略</label>
                    <GlassSelect
                      value={appInfo.errorHandling}
                      onChange={(e) => setAppInfo({ ...appInfo, errorHandling: e.target.value as any })}
                      className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 bg-white"
                    >
                      <option value="stop">遇错即停</option>
                      <option value="continue">遇错继续</option>
                      <option value="retry">遇错重试</option>
                    </GlassSelect>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">最大重试次数</label>
                      <input
                        type="number"
                        value={appInfo.maxRetries}
                        onChange={(e) => setAppInfo({ ...appInfo, maxRetries: parseInt(e.target.value, 10) || 0 })}
                        className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">超时时间 (秒)</label>
                      <input
                        type="number"
                        value={appInfo.timeout}
                        onChange={(e) => setAppInfo({ ...appInfo, timeout: parseInt(e.target.value, 10) || 0 })}
                        className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <hr className="border-gray-100" />

              <div>
                <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-2 border-blue-600 pl-2">应用统计</h3>
                <div className="grid grid-cols-3 gap-4">
                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
                    <p className="text-xs text-gray-500">节点数</p>
                    <p className="text-2xl font-bold text-gray-800">{nodes.length}</p>
                  </div>
                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
                    <p className="text-xs text-gray-500">已连接边</p>
                    <p className="text-2xl font-bold text-gray-800">{edges.length}</p>
                  </div>
                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
                    <p className="text-xs text-gray-500">已授权业务线</p>
                    <p className="text-2xl font-bold text-gray-800">{authorizedBizLines.length}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'business' && (
          <div className="h-full overflow-y-auto p-8 bg-[#f8f9fa]">
            <div className="max-w-3xl mx-auto bg-white rounded-xl border border-gray-200 p-8">
              <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-2 border-blue-600 pl-2">业务线授权</h3>
              <p className="text-xs text-gray-500 mb-4">选择允许调用该工作流应用的业务线。</p>
              <div className="space-y-2">
                {PLATFORM_BUSINESS_LINES.map((b) => {
                  const enabled = authorizedBizLines.includes(b.id);
                  return (
                    <label key={b.id} className={`flex items-center justify-between p-3 border rounded-lg cursor-pointer transition-colors ${enabled ? 'border-blue-300 bg-blue-50/50' : 'border-gray-200 hover:bg-gray-50'}`}>
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-xs font-bold">{b.manager.charAt(0)}</div>
                        <div>
                          <p className="text-sm font-medium text-gray-800">{b.name}</p>
                          <p className="text-xs text-gray-500">负责人：{b.manager}</p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => toggleBizLine(b.id)}
                        className="w-4 h-4 accent-blue-600"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'history' && (
          <div className="dark h-full bg-[#0a0a0a]">
            <ExecutionHistoryList records={executions} onViewDetails={handleViewExecDetails} />
          </div>
        )}
      </div>

      <ExecutionDetailsDialog
        isOpen={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        execution={selectedExecution}
      />
    </div>
  );
}
