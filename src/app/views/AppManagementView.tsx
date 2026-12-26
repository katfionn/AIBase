import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  RotateCcw,
  Eye,
  Pencil,
  Trash2,
  Play,
  Save,
  Rocket,
  ArrowLeft,
  X,
  Layers,
  Workflow as WorkflowIcon,
  GitMerge,
  MessageSquare,
  Send,
  Sparkles,
  Sliders,
  Code2,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Database,
  BookOpen,
  Wrench,
  ShieldAlert,
  FormInput,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import {
  evaluateGuardrailRules,
  type SimpleApp,
  type SimpleAppConfig,
  type AppInputField,
  type WorkflowApp,
  type PipelineApp,
  type ChatApp,
  type CapabilityCategory,
  type PublishStatus,
  type TaskRecord,
} from '../types/platform';
import { DataTableFooter } from '../components/platform/DataTableFooter';
import { ConfirmModal } from '../components/platform/ConfirmModal';
import { AppIconPicker } from '../components/platform/AppIconPicker';
import { OgSelect } from '../components/obsidian/OgSelect';
import { DEFAULT_ICON_BY_KEY } from '../utils/appIcons';
import { executeAppDryRun, ProductionInvokeError } from '../services/dataAdapter';
import { formatDateTime } from '../utils/formatDate';
import { WorkflowStudioView } from './WorkflowStudioView';
import { PipelineEditorView } from './PipelineEditorView';
import {
  DemoFallbackNotice,
  MediaPreviewBlock,
  ModelInvokeErrorCard,
  type InvokeErrorState,
} from '../components/platform/ModelInvokeErrorCard';
import { getModelReadiness, normalizeModelConfig } from '../utils/modelConfigRegistry';
import { getCapabilityParamGovernanceState, getParamDisplayLabel } from '../utils/modelGovernance';
import { ProviderIcon } from '../components/models/ProviderIcon';
import { GlassSelect } from '../components/obsidian/GlassSelect';

type AppSubTab = 'simple' | 'workflow' | 'pipeline' | 'chat';

const AVAILABLE_TOOLS = [
  { id: 'web_search', label: '联网检索', desc: '实时查询公开网页信息' },
  { id: 'file_read', label: '文档读取', desc: '解析上传的文档与表格' },
  { id: 'code_exec', label: '公式计算', desc: '在沙盒中执行结构化计算' },
  { id: 'http_fetch', label: 'HTTP 请求', desc: '调用外部 Webhook 接口' },
];

const AVAILABLE_MCP = [
  { id: 'mcp_lark', label: '飞书多维表格', desc: '读写飞书云文档与表格' },
  { id: 'mcp_github', label: 'GitHub 仓库', desc: '查询代码与 Issue 状态' },
  { id: 'mcp_sql', label: '只读数据看板', desc: '执行预设统计查询' },
];

const nowStr = () => formatDateTime();

function AppThumb({ iconUrl, name, fallbackKey }: { iconUrl?: string; name: string; fallbackKey: string }) {
  const src = iconUrl || DEFAULT_ICON_BY_KEY[fallbackKey];
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className="w-8 h-8 rounded-lg object-cover border border-[#E5E7EB] shrink-0"
      />
    );
  }
  return (
    <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] font-semibold flex items-center justify-center shrink-0 text-xs">
      {name.slice(0, 1)}
    </div>
  );
}

function SwitchToggle({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer disabled:opacity-50 ${
        checked ? 'bg-[#2563EB]' : 'bg-[#D1D5DB]'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transform transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function AppManagementView() {
  const {
    db,
    currentUser,
    upsertSimpleApp,
    deleteSimpleApp,
    upsertWorkflowApp,
    deleteWorkflowApp,
    upsertPipelineApp,
    deletePipelineApp,
    upsertChatApp,
    deleteChatApp,
  } = usePlatform();

  const [activeTab, setActiveTab] = useState<AppSubTab>('simple');

  // 简单应用筛选
  const [nameQ, setNameQ] = useState('');
  const [descQ, setDescQ] = useState('');
  const [capCatQ, setCapCatQ] = useState<'' | CapabilityCategory>('');
  const [statusQ, setStatusQ] = useState<'' | PublishStatus>('');
  const [creatorQ, setCreatorQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // 工作流/管道流/对话型筛选
  const [otherQ, setOtherQ] = useState('');
  const [otherStatusQ, setOtherStatusQ] = useState<'' | PublishStatus>('');

  // 二级编辑状态
  const [editingSimple, setEditingSimple] = useState<{ app: SimpleApp; readOnly: boolean } | null>(null);
  const [editingWorkflowId, setEditingWorkflowId] = useState<string | null>(null);
  const [editingPipelineId, setEditingPipelineId] = useState<string | null>(null);
  const [editingChat, setEditingChat] = useState<ChatApp | null>(null);

  // 统一新增弹窗（所有 4 类应用均支持图标、名称、描述）
  const [createType, setCreateType] = useState<AppSubTab | null>(null);
  const [createForm, setCreateForm] = useState({ name: '', desc: '', iconUrl: '' });

  // 删除确认弹窗
  const [deleteTarget, setDeleteTarget] = useState<{ type: AppSubTab; id: string; name: string } | null>(null);

  const activeWorkflow = useMemo(
    () => db.workflowApps.find((w) => w.id === editingWorkflowId) || null,
    [db.workflowApps, editingWorkflowId]
  );

  const activePipeline = useMemo(
    () => db.pipelineApps.find((p) => p.id === editingPipelineId) || null,
    [db.pipelineApps, editingPipelineId]
  );

  if (activeWorkflow) {
    return <WorkflowStudioView workflow={activeWorkflow} onClose={() => setEditingWorkflowId(null)} />;
  }
  if (activePipeline) {
    return <PipelineEditorView pipeline={activePipeline} onClose={() => setEditingPipelineId(null)} />;
  }
  if (editingSimple) {
    return (
      <SimpleAppStudio
        app={editingSimple.app}
        readOnly={editingSimple.readOnly}
        onClose={() => setEditingSimple(null)}
      />
    );
  }
  if (editingChat) {
    return <ChatAppStudioPanel app={editingChat} onClose={() => setEditingChat(null)} />;
  }

  const openCreateModal = (type: AppSubTab) => {
    setCreateType(type);
    setCreateForm({
      name: '',
      desc: '',
      iconUrl: DEFAULT_ICON_BY_KEY[type === 'simple' ? 'text' : type] || DEFAULT_ICON_BY_KEY.text,
    });
  };

  // 列表过滤
  const filteredSimple = db.simpleApps
    .filter((a) => (!nameQ.trim() || a.name.toLowerCase().includes(nameQ.trim().toLowerCase())))
    .filter((a) => (!descQ.trim() || a.desc.toLowerCase().includes(descQ.trim().toLowerCase())))
    .filter((a) => (!capCatQ || a.capability.startsWith(`${capCatQ}/`)))
    .filter((a) => (!statusQ || a.status === statusQ))
    .filter((a) => (!creatorQ.trim() || a.creator.toLowerCase().includes(creatorQ.trim().toLowerCase())))
    .sort((a, b) => b.updateTime.localeCompare(a.updateTime));

  const simpleTotalPages = Math.max(1, Math.ceil(filteredSimple.length / pageSize));
  const safeSimplePage = Math.min(page, simpleTotalPages);
  const pagedSimple = filteredSimple.slice((safeSimplePage - 1) * pageSize, safeSimplePage * pageSize);

  const qLower = otherQ.trim().toLowerCase();
  const filteredWorkflows = db.workflowApps
    .filter((w) => !qLower || w.name.toLowerCase().includes(qLower) || w.desc.toLowerCase().includes(qLower))
    .filter((w) => !otherStatusQ || w.status === otherStatusQ)
    .sort((a, b) => b.updateTime.localeCompare(a.updateTime));

  const filteredPipelines = db.pipelineApps
    .filter((p) => !qLower || p.name.toLowerCase().includes(qLower) || p.desc.toLowerCase().includes(qLower))
    .filter((p) => !otherStatusQ || p.status === otherStatusQ)
    .sort((a, b) => b.updateTime.localeCompare(a.updateTime));

  const filteredChats = db.chatApps
    .filter((c) => !qLower || c.name.toLowerCase().includes(qLower) || c.desc.toLowerCase().includes(qLower))
    .filter((c) => !otherStatusQ || c.status === otherStatusQ)
    .sort((a, b) => b.updateTime.localeCompare(a.updateTime));

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!createType) return;
    if (!createForm.iconUrl) {
      toast.error('请上传或选择一个应用图标');
      return;
    }
    const cleanName = createForm.name.trim();
    if (!cleanName) {
      toast.error('请输入应用名称');
      return;
    }
    if (createType === 'simple' && cleanName.length > 20) {
      toast.error('应用名称不能超过 20 字');
      return;
    }
    if (createForm.desc.trim().length > 100) {
      toast.error('应用描述不能超过 100 字');
      return;
    }

    const ts = nowStr();
    const creator = currentUser?.name || '平台管理员';
    const firstTextCap = db.capabilities.find((c) => c.category === 'text') || db.capabilities[0];

    if (createType === 'simple') {
      const created: SimpleApp = {
        id: `app_${Date.now().toString().slice(-6)}`,
        name: cleanName,
        desc: createForm.desc.trim() || '暂无描述',
        iconUrl: createForm.iconUrl,
        capability: '尚未配置',
        status: 'unpublished',
        calls: 0,
        creator,
        createTime: ts,
        updateTime: ts,
        config: null,
      };
      upsertSimpleApp(created);
      setCreateType(null);
      setEditingSimple({ app: created, readOnly: false });
      toast.success('应用已创建，请完成能力与字段配置');
      return;
    }

    if (createType === 'workflow') {
      const wf: WorkflowApp = {
        id: `wf_${Date.now().toString().slice(-6)}`,
        name: cleanName,
        desc: createForm.desc.trim() || '多节点自动化编排工作流',
        iconUrl: createForm.iconUrl,
        creator,
        status: 'unpublished',
        runs: 0,
        createTime: ts,
        updateTime: ts,
        errorHandling: 'stop',
        maxRetries: 1,
        timeoutSec: 120,
        authorizedBizLines: [],
        nodes: [
          {
            id: 'node_trigger_init',
            type: 'workflowNode',
            position: { x: 80, y: 180 },
            data: { label: '开始触发', nodeType: '手动触发', category: 'trigger', inputSchema: 'user_input (string)' },
          },
          {
            id: 'node_ai_init',
            type: 'workflowNode',
            position: { x: 390, y: 165 },
            data: {
              label: firstTextCap?.name || 'AI 推理节点',
              nodeType: '平台 AI 能力',
              category: 'platform-ai',
              capabilityId: firstTextCap?.id || '',
              capabilityType: firstTextCap?.category || 'text',
              promptTemplate: '{{user_input}}',
              temperature: 0.7,
              maxTokens: 1024,
            },
          },
          {
            id: 'node_end_init',
            type: 'workflowNode',
            position: { x: 710, y: 180 },
            data: {
              label: '结束输出',
              nodeType: '结束输出',
              category: 'end',
              outputMapping: '{\n  "result": "{{node_ai_init.text}}"\n}',
            },
          },
        ],
        edges: [
          { id: 'e_init_1', source: 'node_trigger_init', target: 'node_ai_init' },
          { id: 'e_init_2', source: 'node_ai_init', target: 'node_end_init' },
        ],
        executions: [],
      };
      upsertWorkflowApp(wf);
      setCreateType(null);
      setEditingWorkflowId(wf.id);
      return;
    }

    if (createType === 'pipeline') {
      const pl: PipelineApp = {
        id: `pl_${Date.now().toString().slice(-6)}`,
        name: cleanName,
        desc: createForm.desc.trim() || '多阶段顺序处理管道流',
        iconUrl: createForm.iconUrl,
        creator,
        status: 'unpublished',
        runs: 0,
        createTime: ts,
        updateTime: ts,
        authorizedBizLines: [],
        stages: [
          {
            id: `stg_${Date.now().toString().slice(-5)}`,
            name: '阶段 1 · 内容处理',
            capabilityId: firstTextCap?.id || '',
            presetId: '',
            promptTemplate: '{{user_input}}',
            outputKey: 'stage_1_out',
            params: { temperature: 0.6, max_tokens: 1024 },
          },
        ],
      };
      upsertPipelineApp(pl);
      setCreateType(null);
      setEditingPipelineId(pl.id);
      return;
    }

    const chat: ChatApp = {
      id: `ch_${Date.now().toString().slice(-6)}`,
      name: cleanName,
      desc: createForm.desc.trim() || '多轮智能对话助手',
      iconUrl: createForm.iconUrl,
      creator,
      status: 'unpublished',
      conversations: 0,
      createTime: ts,
      updateTime: ts,
      capabilityId: firstTextCap?.id || '',
      temperature: 0.5,
      maxTokens: 2048,
      presetId: '',
      systemPrompt: '你是专业高效的业务问答助手，请以清晰、准确、结构化的方式回答问题。',
      enabledTools: ['file_read'],
      enabledMCP: [],
      knowledgeBaseIds: [],
      authorizedBizLines: [],
    };
    upsertChatApp(chat);
    setCreateType(null);
    setEditingChat(chat);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.type === 'simple') deleteSimpleApp(deleteTarget.id);
    else if (deleteTarget.type === 'workflow') deleteWorkflowApp(deleteTarget.id);
    else if (deleteTarget.type === 'pipeline') deletePipelineApp(deleteTarget.id);
    else deleteChatApp(deleteTarget.id);
    toast.success(`已删除「${deleteTarget.name}」`);
    setDeleteTarget(null);
  };

  const tabs: { id: AppSubTab; label: string; count: number; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'simple', label: '简单应用', count: db.simpleApps.length, icon: Layers },
    { id: 'workflow', label: '工作流', count: db.workflowApps.length, icon: WorkflowIcon },
    { id: 'pipeline', label: '管道流', count: db.pipelineApps.length, icon: GitMerge },
    { id: 'chat', label: '对话应用', count: db.chatApps.length, icon: MessageSquare },
  ];

  const activeTabLabel = tabs.find((t) => t.id === activeTab)?.label || '应用';

  return (
    <div className="space-y-4">
      {/* 顶部栏 */}
      <div className="bg-white border border-[#E5E7EB] rounded-2xl px-5 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <h1 className="text-base font-semibold text-[#111827]">应用列表</h1>
          <button
            type="button"
            onClick={() => openCreateModal(activeTab)}
            className="og-btn-primary h-9 px-4 text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            新建{activeTabLabel}
          </button>
        </div>

        <div className="flex items-center gap-6 border-t border-[#F3F4F6] overflow-x-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setPage(1);
                }}
                className={`relative flex items-center gap-2 py-3 text-sm font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  active ? 'text-[#2563EB]' : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-xs tabular-nums ${
                    active ? 'bg-[#EFF6FF] text-[#2563EB]' : 'bg-[#F3F4F6] text-[#6B7280]'
                  }`}
                >
                  {tab.count}
                </span>
                {active && <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#2563EB]" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. 简单应用 */}
      {activeTab === 'simple' && (
        <div key="tab-simple" className="space-y-4 og-tab-enter">
          <div className="bg-white border border-[#E5E7EB] rounded-xl p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-xs text-[#6B7280] mb-1.5">应用名称</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={nameQ}
                    onChange={(e) => {
                      setNameQ(e.target.value);
                      setPage(1);
                    }}
                    placeholder="搜索名称"
                    className="w-full h-8 pl-8 pr-2.5 text-xs border border-[#D1D5DB] rounded-[10px] focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#6B7280] mb-1.5">应用描述</label>
                <input
                  value={descQ}
                  onChange={(e) => {
                    setDescQ(e.target.value);
                    setPage(1);
                  }}
                  placeholder="搜索描述"
                  className="w-full h-8 px-2.5 text-xs border border-[#D1D5DB] rounded-[10px] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#6B7280] mb-1.5">AI 能力类型</label>
                <OgSelect
                  size="sm"
                  ariaLabel="AI 能力类型"
                  value={capCatQ}
                  onChange={(val) => {
                    setCapCatQ(val as '' | CapabilityCategory);
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: '全部类型' },
                    { value: 'text', label: '文本' },
                    { value: 'img', label: '生图' },
                    { value: 'audio', label: '音频' },
                    { value: 'video', label: '视频' },
                  ]}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs text-[#6B7280] mb-1.5">状态</label>
                <OgSelect
                  size="sm"
                  ariaLabel="应用发布状态"
                  value={statusQ}
                  onChange={(val) => {
                    setStatusQ(val as '' | PublishStatus);
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: '全部状态' },
                    { value: 'published', label: '已上架' },
                    { value: 'unpublished', label: '未上架' },
                  ]}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs text-[#6B7280] mb-1.5">创建人</label>
                <input
                  value={creatorQ}
                  onChange={(e) => {
                    setCreatorQ(e.target.value);
                    setPage(1);
                  }}
                  placeholder="创建人姓名"
                  className="w-full h-8 px-2.5 text-xs border border-[#D1D5DB] rounded-[10px] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setNameQ('');
                    setDescQ('');
                    setCapCatQ('');
                    setStatusQ('');
                    setCreatorQ('');
                    setPage(1);
                  }}
                  className="og-btn-ghost h-8 px-3.5 text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  重置
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-xs font-medium text-[#4B5563]">
                    <th className="py-3 px-2.5 whitespace-nowrap">应用 ID</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">图标与名称</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">应用描述</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">AI 能力</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">输入字段</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">状态</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">调用次数</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">创建人</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">更新时间</th>
                    <th className="py-3 px-2.5 text-left whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F4F6] text-xs">
                  {pagedSimple.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-[#6B7280]">
                        暂无符合条件的简单应用
                      </td>
                    </tr>
                  ) : (
                    pagedSimple.map((app) => {
                      const fieldCount = app.config?.inputFields?.length || 0;
                      const cat = app.capability.split('/')[0] || 'text';
                      return (
                        <tr key={app.id} className="hover:bg-[#F9FAFB]">
                          <td className="py-3 px-2.5 font-mono text-[11px] text-[#6B7280] whitespace-nowrap">{app.id}</td>
                          <td className="py-3 px-2.5 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <AppThumb iconUrl={app.iconUrl} name={app.name} fallbackKey={cat} />
                              <span className="font-medium text-[#111827]">{app.name}</span>
                            </div>
                          </td>
                          <td className="py-3 px-2.5 text-[#4B5563] max-w-[130px] truncate" title={app.desc}>
                            {app.desc}
                          </td>
                          <td className="py-3 px-2.5 font-mono whitespace-nowrap">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[11px] ${
                                app.capability === '尚未配置'
                                  ? 'bg-[#FFFBEB] text-[#B45309]'
                                  : 'bg-[#F3F4F6] text-[#111827]'
                              }`}
                            >
                              {app.capability}
                            </span>
                          </td>
                          <td className="py-3 px-2.5 text-[#4B5563] tabular-nums whitespace-nowrap">
                            {fieldCount > 0 ? `${fieldCount} 个字段` : '默认输入'}
                          </td>
                          <td className="py-3 px-2.5 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded ${
                                app.status === 'published'
                                  ? 'bg-[#ECFDF5] text-[#059669]'
                                  : 'bg-[#F3F4F6] text-[#6B7280]'
                              }`}
                            >
                              {app.status === 'published' ? '已上架' : '未上架'}
                            </span>
                          </td>
                          <td className="py-3 px-2.5 tabular-nums text-[#111827] whitespace-nowrap">{app.calls.toLocaleString()}</td>
                          <td className="py-3 px-2.5 text-[#4B5563] whitespace-nowrap">{app.creator}</td>
                          <td className="py-3 px-2.5 font-mono text-[11px] tabular-nums text-[#6B7280] whitespace-nowrap">{app.updateTime}</td>
                          <td className="py-3 px-2.5 text-left whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingSimple({ app, readOnly: true })}
                                className="text-[#4B5563] hover:text-[#111827] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                查看
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingSimple({ app, readOnly: false })}
                                className="text-[#2563EB] hover:text-[#1D4ED8] font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                编辑
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget({ type: 'simple', id: app.id, name: app.name })}
                                className="text-[#DC2626] hover:text-[#B91C1C] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                删除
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
            <DataTableFooter
              total={filteredSimple.length}
              page={safeSimplePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(s) => {
                setPageSize(s);
                setPage(1);
              }}
            />
          </div>
        </div>
      )}

      {/* 2. 工作流 / 3. 管道流 / 4. 对话应用 */}
      {activeTab !== 'simple' && (
        <>
          <div className="bg-white border border-[#E5E7EB] rounded-xl p-4 flex flex-wrap items-center gap-3 og-tab-enter">
            <div className="relative w-72">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={otherQ}
                onChange={(e) => setOtherQ(e.target.value)}
                placeholder="搜索应用名称或描述"
                className="w-full h-8 pl-8 pr-2.5 text-xs border border-[#D1D5DB] rounded-[10px] focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <OgSelect
              size="sm"
              ariaLabel="应用发布状态"
              value={otherStatusQ}
              onChange={(val) => setOtherStatusQ(val as '' | PublishStatus)}
              options={[
                { value: '', label: '全部状态' },
                { value: 'published', label: '已上架' },
                { value: 'unpublished', label: '未上架' },
              ]}
              className="w-32"
            />
            {(otherQ || otherStatusQ) && (
              <button
                type="button"
                onClick={() => {
                  setOtherQ('');
                  setOtherStatusQ('');
                }}
                className="og-btn-ghost h-8 px-3 text-xs"
              >
                重置
              </button>
            )}
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#4B5563] font-medium">
                    <th className="py-3 px-4">应用 ID</th>
                    <th className="py-3 px-4">图标与名称</th>
                    <th className="py-3 px-4">应用描述</th>
                    <th className="py-3 px-4">
                      {activeTab === 'workflow' ? '节点规模' : activeTab === 'pipeline' ? '阶段数' : 'AI 能力'}
                    </th>
                    <th className="py-3 px-4">状态</th>
                    <th className="py-3 px-4">调用次数</th>
                    <th className="py-3 px-4">创建人</th>
                    <th className="py-3 px-4">更新时间</th>
                    <th className="py-3 px-4 text-left">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F4F6]">
                  {activeTab === 'workflow' &&
                    filteredWorkflows.map((wf) => (
                      <tr key={wf.id} className="hover:bg-[#F9FAFB]">
                        <td className="py-3 px-4 font-mono text-[11px] text-[#6B7280] whitespace-nowrap">{wf.id}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            <AppThumb iconUrl={wf.iconUrl} name={wf.name} fallbackKey="workflow" />
                            <span className="font-medium text-[#111827]">{wf.name}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[#4B5563] max-w-xs truncate" title={wf.desc}>
                          {wf.desc}
                        </td>
                        <td className="py-3 px-4 tabular-nums text-[#374151] whitespace-nowrap">
                          {wf.nodes.length} 节点 / {wf.edges.length} 连线
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded ${
                              wf.status === 'published' ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#F3F4F6] text-[#6B7280]'
                            }`}
                          >
                            {wf.status === 'published' ? '已上架' : '未上架'}
                          </span>
                        </td>
                        <td className="py-3 px-4 tabular-nums">{wf.runs.toLocaleString()}</td>
                        <td className="py-3 px-4 text-[#4B5563] whitespace-nowrap">{wf.creator}</td>
                        <td className="py-3 px-4 tabular-nums text-[#6B7280] whitespace-nowrap">{wf.updateTime}</td>
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setEditingWorkflowId(wf.id)}
                              className="text-[#2563EB] hover:underline font-medium cursor-pointer"
                            >
                              编排画布
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ type: 'workflow', id: wf.id, name: wf.name })}
                              className="text-[#DC2626] hover:underline cursor-pointer"
                            >
                              删除
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}

                  {activeTab === 'pipeline' &&
                    filteredPipelines.map((pl) => (
                      <tr key={pl.id} className="hover:bg-[#F9FAFB]">
                        <td className="py-3 px-4 font-mono text-[11px] text-[#6B7280] whitespace-nowrap">{pl.id}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            <AppThumb iconUrl={pl.iconUrl} name={pl.name} fallbackKey="pipeline" />
                            <span className="font-medium text-[#111827]">{pl.name}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[#4B5563] max-w-xs truncate" title={pl.desc}>
                          {pl.desc}
                        </td>
                        <td className="py-3 px-4 tabular-nums text-[#374151] whitespace-nowrap">{pl.stages.length} 个阶段</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded ${
                              pl.status === 'published' ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#F3F4F6] text-[#6B7280]'
                            }`}
                          >
                            {pl.status === 'published' ? '已上架' : '未上架'}
                          </span>
                        </td>
                        <td className="py-3 px-4 tabular-nums">{pl.runs.toLocaleString()}</td>
                        <td className="py-3 px-4 text-[#4B5563] whitespace-nowrap">{pl.creator}</td>
                        <td className="py-3 px-4 tabular-nums text-[#6B7280] whitespace-nowrap">{pl.updateTime}</td>
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setEditingPipelineId(pl.id)}
                              className="text-[#2563EB] hover:underline font-medium cursor-pointer"
                            >
                              编辑阶段
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ type: 'pipeline', id: pl.id, name: pl.name })}
                              className="text-[#DC2626] hover:underline cursor-pointer"
                            >
                              删除
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}

                  {activeTab === 'chat' &&
                    filteredChats.map((ch) => (
                      <tr key={ch.id} className="hover:bg-[#F9FAFB]">
                        <td className="py-3 px-4 font-mono text-[11px] text-[#6B7280] whitespace-nowrap">{ch.id}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            <AppThumb iconUrl={ch.iconUrl} name={ch.name} fallbackKey="chat" />
                            <span className="font-medium text-[#111827]">{ch.name}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[#4B5563] max-w-xs truncate" title={ch.desc}>
                          {ch.desc}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#111827] whitespace-nowrap">{ch.capabilityId || '未配置'}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded ${
                              ch.status === 'published' ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#F3F4F6] text-[#6B7280]'
                            }`}
                          >
                            {ch.status === 'published' ? '已上架' : '未上架'}
                          </span>
                        </td>
                        <td className="py-3 px-4 tabular-nums">{ch.conversations.toLocaleString()}</td>
                        <td className="py-3 px-4 text-[#4B5563] whitespace-nowrap">{ch.creator}</td>
                        <td className="py-3 px-4 tabular-nums text-[#6B7280] whitespace-nowrap">{ch.updateTime}</td>
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setEditingChat(ch)}
                              className="text-[#2563EB] hover:underline font-medium cursor-pointer"
                            >
                              配置与调试
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ type: 'chat', id: ch.id, name: ch.name })}
                              className="text-[#DC2626] hover:underline cursor-pointer"
                            >
                              删除
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 统一新建应用弹窗（含图标、名称、描述） */}
      {createType && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSubmit}
            className="bg-white border border-[#E5E7EB] rounded-xl w-full max-w-lg shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-[#E5E7EB] flex items-center justify-between">
              <div className="text-sm font-semibold text-[#111827]">
                新建
                {createType === 'simple'
                  ? '简单应用'
                  : createType === 'workflow'
                    ? '工作流应用'
                    : createType === 'pipeline'
                      ? '管道流应用'
                      : '对话应用'}
              </div>
              <button
                type="button"
                onClick={() => setCreateType(null)}
                className="p-1 rounded text-[#6B7280] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div>
                <label className="block text-[#374151] font-medium mb-2">
                  应用图标 <span className="text-[#DC2626]">*</span>
                </label>
                <AppIconPicker
                  value={createForm.iconUrl}
                  onChange={(url) => setCreateForm((f) => ({ ...f, iconUrl: url }))}
                />
              </div>

              <div>
                <label className="block text-[#374151] font-medium mb-1.5">
                  应用名称 <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  value={createForm.name}
                  maxLength={createType === 'simple' ? 20 : 40}
                  onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="输入便于业务方识别的名称"
                  className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-md focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <div>
                <label className="block text-[#374151] font-medium mb-1.5">应用描述</label>
                <textarea
                  rows={3}
                  maxLength={100}
                  value={createForm.desc}
                  onChange={(e) => setCreateForm((f) => ({ ...f, desc: e.target.value }))}
                  placeholder="简要说明适用场景与产出内容（100 字以内）"
                  className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-md focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="px-6 py-3.5 bg-[#F9FAFB] border-t border-[#E5E7EB] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateType(null)}
                className="px-4 py-1.5 text-xs border border-[#D1D5DB] rounded-md bg-white text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-medium bg-[#2563EB] text-white rounded-md hover:bg-[#1D4ED8] cursor-pointer"
              >
                创建并配置
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="确认删除应用"
        description={`确定要删除「${deleteTarget?.name || ''}」吗？相关业务线的接口授权也将同步解除。`}
        confirmLabel="确认删除"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

// =========================================================================
// 简单应用双栏配置与调试工作台
// =========================================================================
function SimpleAppStudio({
  app,
  readOnly,
  onClose,
}: {
  app: SimpleApp;
  readOnly: boolean;
  onClose: () => void;
}) {
  const {
    db,
    runtimeMode,
    currentUser,
    upsertSimpleApp,
    appendTask,
    recordGuardrailHits,
    dispatchTaskAlert,
    flowTaskToDataset,
  } = usePlatform();

  const initialCapId = app.config?.capabilityId || db.capabilities[0]?.id || '';
  const [name, setName] = useState(app.name);
  const [desc, setDesc] = useState(app.desc);
  const [iconUrl, setIconUrl] = useState(app.iconUrl || DEFAULT_ICON_BY_KEY[app.capability.split('/')[0] || 'text'] || DEFAULT_ICON_BY_KEY.text);
  const [status, setStatus] = useState<PublishStatus>(app.status);
  const [cfg, setCfg] = useState<SimpleAppConfig>({
    capabilityId: initialCapId,
    promptPresetId: app.config?.promptPresetId || '',
    promptTemplate: app.config?.promptTemplate || '{{user_input}}',
    enableTranslation: app.config?.enableTranslation ?? false,
    targetLanguage: app.config?.targetLanguage || 'en',
    inputFields: app.config?.inputFields ? app.config.inputFields.map((f) => ({ ...f })) : [],
    temperature: app.config?.temperature ?? 0.7,
    maxTokens: app.config?.maxTokens ?? 2048,
    topP: app.config?.topP ?? 0.9,
    imageSize: app.config?.imageSize || '1024x1024',
    watermark: app.config?.watermark ?? false,
    maxImages: app.config?.maxImages ?? 1,
    voice: app.config?.voice || 'nova',
    audioSpeed: app.config?.audioSpeed ?? 1.0,
    audioFormat: app.config?.audioFormat || 'mp3',
    videoDuration: app.config?.videoDuration ?? 5,
    videoResolution: app.config?.videoResolution || '1080p',
    videoAspectRatio: app.config?.videoAspectRatio || '16:9',
    videoFps: app.config?.videoFps ?? 24,
    extraParams: app.config?.extraParams ? { ...app.config.extraParams } : undefined,
    paramVersions: app.config?.paramVersions ? { ...app.config.paramVersions } : undefined,
    invalidatedParams: app.config?.invalidatedParams ? [...app.config.invalidatedParams] : undefined,
  });

  // 自定义字段编辑器弹窗状态
  const [fieldModalOpen, setFieldModalOpen] = useState(false);
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [fieldDraft, setFieldDraft] = useState<{
    key: string;
    label: string;
    type: AppInputField['type'];
    required: boolean;
    placeholder: string;
    defaultValue: string;
    optionsText: string;
  }>({
    key: '',
    label: '',
    type: 'text',
    required: false,
    placeholder: '',
    defaultValue: '',
    optionsText: '',
  });

  // 调试输入状态（动态绑定 inputFields 默认值）
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const f of app.config?.inputFields || []) {
      init[f.key] = f.defaultValue || '';
    }
    return init;
  });
  const [testInput, setTestInput] = useState('轻量户外冲锋衣，防风防水透气，适合春季徒步与城市通勤');
  const [testing, setTesting] = useState(false);
  const [showRequestPreview, setShowRequestPreview] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [testResult, setTestResult] = useState<{
    output: string;
    mediaUrl?: string;
    latencyMs: number;
    taskId: string;
    blocked?: boolean;
    guardrailNote?: string;
    isFallbackMock?: boolean;
    fallbackReason?: string;
    channelName?: string;
  } | null>(null);
  const [invokeError, setInvokeError] = useState<InvokeErrorState | null>(null);

  const selectedCap = db.capabilities.find((c) => c.id === cfg.capabilityId);
  const capCat: CapabilityCategory = selectedCap?.category || 'text';
  const boundModel = useMemo(() => {
    if (!selectedCap?.baseModel) return undefined;
    const raw = db.models.find((m) => m.id === selectedCap.baseModel);
    return raw ? normalizeModelConfig(raw) : undefined;
  }, [db.models, selectedCap?.baseModel]);
  const modelReadiness = useMemo(
    () => getModelReadiness(boundModel, db.channels, db.deployments),
    [boundModel, db.channels, db.deployments]
  );
  const activeModelHpCount =
    boundModel && boundModel.hyperparametersEnabled !== false
      ? (boundModel.hyperparameters || []).filter((h) => h.key.trim()).length
      : 0;
  const enabledParamSet = useMemo(() => new Set(selectedCap?.enabledParams || []), [selectedCap]);
  const supportsTranslation = capCat === 'img' || capCat === 'video';
  const selectedPreset = db.presets.find((p) => p.id === cfg.promptPresetId);
  const inputFields = cfg.inputFields || [];

  const businessFields = useMemo(() => {
    const list: { bizName: string; field: string; meaning: string }[] = [];
    for (const biz of db.businessLines) {
      if (!biz.enableFields) continue;
      for (const bf of biz.businessFields) {
        if (bf.field.trim()) {
          list.push({ bizName: biz.name, field: bf.field.trim(), meaning: bf.meaning });
        }
      }
    }
    return list;
  }, [db.businessLines]);

  const assembledPreview = useMemo(() => {
    const today = formatDateTime().slice(0, 10);
    const userName = currentUser?.name || '平台管理员';
    const rawUser = testInput.trim() || '<user_input>';
    let rendered = cfg.promptTemplate
      .replace(/\{\{user_input\}\}/g, rawUser)
      .replace(/\{\{sys\.date\}\}/g, today)
      .replace(/\{\{sys\.user\}\}/g, userName);

    for (const f of inputFields) {
      const val = fieldValues[f.key] ?? f.defaultValue ?? `<${f.label}>`;
      const re = new RegExp(`\\{\\{input\\.${f.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}\\}`, 'g');
      rendered = rendered.replace(re, val || `<${f.label}>`);
    }
    for (const bf of businessFields) {
      const re = new RegExp(`\\{\\{biz\\.${bf.field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}\\}`, 'g');
      rendered = rendered.replace(re, `[${bf.meaning}]`);
    }

    if (capCat === 'text') {
      return {
        systemPrompt: selectedPreset ? selectedPreset.content : '',
        finalPrompt: rendered,
      };
    }
    const prefix = selectedPreset ? `${selectedPreset.content.trim()} ` : '';
    const nonTextPrompt = rendered.replace(rawUser, `${prefix}${rawUser}`);
    return { systemPrompt: '', finalPrompt: nonTextPrompt };
  }, [cfg.promptTemplate, selectedPreset, capCat, testInput, currentUser?.name, inputFields, fieldValues, businessFields]);

  const hasDisallowedNonTextVars =
    capCat !== 'text' && (/\{\{sys\./.test(cfg.promptTemplate) || /\{\{biz\./.test(cfg.promptTemplate));

  const insertToken = (token: string) => {
    if (readOnly) return;
    setCfg((prev) => ({
      ...prev,
      promptTemplate: prev.promptTemplate ? `${prev.promptTemplate} ${token}` : token,
    }));
  };

  const openAddField = () => {
    setEditingFieldId(null);
    setFieldDraft({
      key: '',
      label: '',
      type: 'text',
      required: false,
      placeholder: '',
      defaultValue: '',
      optionsText: '',
    });
    setFieldModalOpen(true);
  };

  const openEditField = (f: AppInputField) => {
    setEditingFieldId(f.id);
    setFieldDraft({
      key: f.key,
      label: f.label,
      type: f.type,
      required: f.required,
      placeholder: f.placeholder || '',
      defaultValue: f.defaultValue || '',
      optionsText: (f.options || []).join('\n'),
    });
    setFieldModalOpen(true);
  };

  const handleSaveField = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = fieldDraft.key.trim().replace(/[^a-zA-Z0-9_]/g, '_');
    const cleanLabel = fieldDraft.label.trim();
    if (!cleanKey || !cleanLabel) {
      toast.error('请填写字段变量名与显示名称');
      return;
    }
    const dup = inputFields.some((f) => f.key === cleanKey && f.id !== editingFieldId);
    if (dup) {
      toast.error(`变量名「${cleanKey}」已存在`);
      return;
    }
    const options =
      fieldDraft.type === 'select'
        ? fieldDraft.optionsText
            .split(/\n|,|，/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    if (fieldDraft.type === 'select' && (!options || options.length === 0)) {
      toast.error('下拉选项字段至少填写 1 个选项');
      return;
    }

    const nextItem: AppInputField = {
      id: editingFieldId || `if_${Date.now().toString().slice(-6)}`,
      key: cleanKey,
      label: cleanLabel,
      type: fieldDraft.type,
      required: fieldDraft.required,
      placeholder: fieldDraft.placeholder.trim() || undefined,
      defaultValue: fieldDraft.defaultValue.trim() || (options?.[0] ?? undefined),
      options,
    };

    const nextFields = editingFieldId
      ? inputFields.map((f) => (f.id === editingFieldId ? nextItem : f))
      : [...inputFields, nextItem];

    setCfg((prev) => ({ ...prev, inputFields: nextFields }));
    if (nextItem.defaultValue) {
      setFieldValues((prev) => ({ ...prev, [nextItem.key]: prev[nextItem.key] ?? nextItem.defaultValue! }));
    }
    setFieldModalOpen(false);
    toast.success(editingFieldId ? '字段已更新' : `已添加字段 {{input.${cleanKey}}}`);
  };

  const removeField = (id: string) => {
    setCfg((prev) => ({ ...prev, inputFields: (prev.inputFields || []).filter((f) => f.id !== id) }));
  };

  const validatePromptRules = () => {
    if (capCat !== 'text' && !cfg.promptTemplate.includes('{{user_input}}')) {
      toast.error('Prompt 模板需包含 {{user_input}} 变量');
      return false;
    }
    if (hasDisallowedNonTextVars) {
      toast.error('非文本能力不支持 {{sys.*}} 或 {{biz.*}} 变量');
      return false;
    }
    return true;
  };

  const handleSave = (nextStatus?: PublishStatus) => {
    if (!name.trim()) {
      toast.error('应用名称不能为空');
      return;
    }
    if (!cfg.capabilityId) {
      toast.error('请选择 AI 能力');
      return;
    }
    if (!validatePromptRules()) return;

    const finalStatus = nextStatus ?? status;
    const hadInvalidated = (cfg.invalidatedParams || []).length > 0;
    const invalidatedLabelStr = (cfg.invalidatedParams || [])
      .slice(0, 3)
      .map((k) => `「${getParamDisplayLabel(k)}」`)
      .join('、');
    const cleanConfig: SimpleAppConfig = {
      ...cfg,
      enableTranslation: supportsTranslation ? cfg.enableTranslation : false,
      invalidatedParams: [],
    };
    upsertSimpleApp({
      ...app,
      name: name.trim(),
      desc: desc.trim(),
      iconUrl,
      capability: cfg.capabilityId,
      status: finalStatus,
      config: cleanConfig,
    });
    setCfg(cleanConfig);
    setStatus(finalStatus);
    if (hadInvalidated) {
      toast.success(`${invalidatedLabelStr}参数已失效并自动清理，应用已按最新配置保存`);
    } else {
      toast.success(
        nextStatus === 'published' ? '已保存并上架' : nextStatus === 'unpublished' ? '已保存并下架' : '配置已保存'
      );
    }
  };

  const handleDryRun = async () => {
    if (!cfg.capabilityId) {
      toast.error('请先选择 AI 能力');
      return;
    }
    for (const f of inputFields) {
      if (f.required && !(fieldValues[f.key] || '').trim()) {
        toast.error(`请填写必填字段「${f.label}」`);
        return;
      }
    }
    if (!testInput.trim()) {
      toast.error('请输入测试内容');
      return;
    }
    if (!validatePromptRules()) return;

    setTesting(true);
    setInvokeError(null);
    try {
      // 实时执行安全与正则过滤规则
      const fullTextToCheck = `${assembledPreview.finalPrompt}\n${testInput}`;
      const guard = evaluateGuardrailRules(fullTextToCheck, db.guardrailRules, capCat);
      if (guard.matchedRules.length > 0) {
        recordGuardrailHits(guard.matchedRules.map((r) => r.id));
      }

      if (guard.blocked) {
        const failedTask: TaskRecord = {
          id: `TSK-${Date.now().toString().slice(-8)}`,
          createTime: nowStr(),
          appType: 'simple',
          appId: app.id,
          appName: name.trim() || app.name,
          businessLine: '平台调试',
          status: 'failed',
          errorCode: 'ERR_CONTENT_POLICY',
          errorMessage: guard.blockReason || '内容命中安全合规拦截规则',
          durationMs: 48,
          inputSummary: testInput.trim().slice(0, 80),
          modelId: selectedCap?.baseModel,
        };
        appendTask(failedTask);
        dispatchTaskAlert(failedTask);
        setTestResult({
          output: `请求已被安全规则拦截：${guard.blockReason}`,
          latencyMs: 48,
          taskId: failedTask.id,
          blocked: true,
          guardrailNote: guard.blockReason,
        });
        toast.error('请求触发安全规则拦截，已记录异常并触发告警通知');
        return;
      }

      const maskedInput = evaluateGuardrailRules(testInput.trim(), db.guardrailRules, capCat).sanitizedText;
      const overrides: Record<string, unknown> = {};
      if (capCat === 'text') {
        if (enabledParamSet.has('temperature')) overrides.temperature = cfg.temperature;
        if (enabledParamSet.has('max_tokens')) overrides.max_tokens = cfg.maxTokens;
        if (enabledParamSet.has('top_p')) overrides.top_p = cfg.topP;
      } else if (capCat === 'img') {
        if (enabledParamSet.has('size') && cfg.imageSize) overrides.size = cfg.imageSize;
        if (enabledParamSet.has('watermark')) overrides.watermark = cfg.watermark;
        if (cfg.maxImages) overrides.n = cfg.maxImages;
      } else if (capCat === 'audio') {
        if (enabledParamSet.has('voice') && cfg.voice) overrides.voice = cfg.voice;
        if (enabledParamSet.has('speed')) overrides.speed = cfg.audioSpeed;
        if (enabledParamSet.has('response_format') && cfg.audioFormat) overrides.response_audio_format = cfg.audioFormat;
      } else if (capCat === 'video') {
        if (enabledParamSet.has('duration')) overrides.duration = cfg.videoDuration;
        if (enabledParamSet.has('resolution') && cfg.videoResolution) overrides.resolution = cfg.videoResolution;
        if (enabledParamSet.has('aspect_ratio') && cfg.videoAspectRatio) overrides.aspect_ratio = cfg.videoAspectRatio;
        if (enabledParamSet.has('fps')) overrides.fps = cfg.videoFps;
      }

      const res = await executeAppDryRun(runtimeMode, {
        appType: 'simple',
        appId: app.id,
        appName: name.trim() || app.name,
        capabilityId: cfg.capabilityId,
        modelId: selectedCap?.baseModel,
        userInput: maskedInput,
        promptPreview: assembledPreview.finalPrompt,
        systemPrompt: assembledPreview.systemPrompt || undefined,
        overrides,
        demoDb: db,
      });
      appendTask(res.task);
      upsertSimpleApp({ ...app, name: name.trim() || app.name, desc: desc.trim(), iconUrl, calls: app.calls + 1 });
      const maskNote = guard.matchedRules.length > 0 ? `已命中脱敏/提醒规则：${guard.matchedRules.map((r) => r.name).join('、')}` : undefined;
      setTestResult({
        output: res.output,
        mediaUrl: res.mediaUrl,
        latencyMs: res.latencyMs,
        taskId: res.task.id,
        guardrailNote: maskNote,
        isFallbackMock: res.isFallbackMock,
        fallbackReason: res.fallbackReason,
        channelName: res.channelName,
      });
      toast.success(
        res.isFallbackMock
          ? `Demo 降级模拟完成（${res.latencyMs}ms）`
          : `真实渠道调用完成（${res.latencyMs}ms）`
      );
    } catch (err) {
      setTestResult(null);
      if (err instanceof ProductionInvokeError) {
        if (err.task) appendTask(err.task);
        setInvokeError({
          message: err.message,
          taskId: err.taskId,
          errorCode: err.errorCode,
        });
        toast.error(err.taskId ? `调用失败（任务 ID: ${err.taskId}）` : err.message);
      } else {
        const msg = err instanceof Error ? err.message : '模型调用失败，请检查模型与渠道配置';
        setInvokeError({ message: msg });
        toast.error(msg);
      }
    } finally {
      setTesting(false);
    }
  };

  const paramGov = (key: string) =>
    getCapabilityParamGovernanceState(boundModel, selectedCap, key);
  const canShowParam = (key: string) => {
    const g = paramGov(key);
    if (g.status === 'hidden') return false;
    if (g.status === 'locked') return true;
    return enabledParamSet.has(key);
  };
  const isParamLocked = (key: string) => paramGov(key).status === 'locked';

  const visibleTextParams = {
    temperature: canShowParam('temperature'),
    max_tokens: canShowParam('max_tokens'),
    top_p: canShowParam('top_p'),
  };
  const visibleImgParams = {
    size: canShowParam('size'),
    watermark: canShowParam('watermark'),
    max_images:
      canShowParam('sequential_image_generation_options.max_images') ||
      canShowParam('sequential_image_generation'),
  };
  const visibleAudioParams = {
    voice: canShowParam('voice'),
    speed: canShowParam('speed'),
    response_format: canShowParam('response_format'),
  };
  const visibleVideoParams = {
    duration: canShowParam('duration'),
    resolution: canShowParam('resolution'),
    aspect_ratio: canShowParam('aspect_ratio'),
    fps: canShowParam('fps'),
  };
  const hasAnyVisibleParam =
    (capCat === 'text' && Object.values(visibleTextParams).some(Boolean)) ||
    (capCat === 'img' && Object.values(visibleImgParams).some(Boolean)) ||
    (capCat === 'audio' && Object.values(visibleAudioParams).some(Boolean)) ||
    (capCat === 'video' && Object.values(visibleVideoParams).some(Boolean));

  return (
    <div className="space-y-4">
      {/* Studio 顶栏 */}
      <div className="bg-white border border-[#E5E7EB] rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[#E5E7EB] rounded-lg text-[#4B5563] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回
          </button>
          <AppThumb iconUrl={iconUrl} name={name || '应用'} fallbackKey={capCat} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#111827] truncate">{name || '未命名应用'}</h2>
              <span
                className={`px-2 py-0.5 text-[11px] rounded-md font-medium ${
                  status === 'published' ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#F3F4F6] text-[#6B7280]'
                }`}
              >
                {status === 'published' ? '已上架' : '未上架'}
              </span>
            </div>
            <div className="text-[11px] text-[#6B7280] font-mono">{app.id}</div>
          </div>
        </div>

        {!readOnly && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSave()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-white border border-[#D1D5DB] text-[#374151] rounded-lg hover:bg-[#F9FAFB] cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              保存
            </button>
            <button
              type="button"
              onClick={() => handleSave(status === 'published' ? 'unpublished' : 'published')}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg cursor-pointer"
            >
              <Rocket className="w-3.5 h-3.5" />
              {status === 'published' ? '保存并下架' : '保存并上架'}
            </button>
          </div>
        )}
      </div>

      {/* 左右双栏工作台 */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* 左侧：模块化配置卡片 */}
        <div className="xl:col-span-7 space-y-4">
          {/* Card 1: 基础信息与图标 */}
          <section className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-semibold text-[#111827]">基础信息</h3>
              <span className="text-[11px] text-[#9CA3AF]">展示在应用列表与业务使用端</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              <div className="md:col-span-5">
                <label className="block text-xs font-medium text-[#374151] mb-2">应用图标</label>
                <AppIconPicker value={iconUrl} onChange={setIconUrl} disabled={readOnly} compact />
              </div>
              <div className="md:col-span-7 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">应用名称</label>
                  <input
                    disabled={readOnly}
                    maxLength={20}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="20 字以内"
                    className="w-full px-3 py-2 text-xs border border-[#D1D5DB] rounded-lg focus:outline-none focus:border-[#2563EB] disabled:bg-[#F9FAFB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">应用描述</label>
                  <textarea
                    rows={2}
                    disabled={readOnly}
                    maxLength={100}
                    value={desc}
                    onChange={(e) => setDesc(e.target.value)}
                    placeholder="说明该应用的用途与适用场景（100 字以内）"
                    className="w-full px-3 py-2 text-xs border border-[#D1D5DB] rounded-lg focus:outline-none focus:border-[#2563EB] disabled:bg-[#F9FAFB]"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Card 2: AI 能力与模型参数 */}
          <section className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#2563EB]" />
                <h3 className="text-[13px] font-semibold text-[#111827]">AI 能力与模型参数</h3>
              </div>
              {selectedCap && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded bg-[#F3F4F6] text-[#374151]">
                    {boundModel && <ProviderIcon provider={boundModel.provider} size={13} />}
                    <span>底模：{selectedCap.baseModel}</span>
                  </span>
                  {boundModel && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded ${
                        boundModel.hyperparametersEnabled === false
                          ? 'bg-[#F3F4F6] text-[#6B7280]'
                          : 'bg-[#EFF6FF] text-[#2563EB]'
                      }`}
                    >
                      {boundModel.hyperparametersEnabled === false
                        ? '模型默认超参已禁用'
                        : `继承模型超参 ${activeModelHpCount} 项`}
                    </span>
                  )}
                </div>
              )}
            </div>

            {selectedCap && !modelReadiness.ready && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-start gap-2">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  <strong className="font-medium">前置链路未就绪：</strong>
                  {modelReadiness.reason}。{modelReadiness.suggestion}
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1.5">绑定能力</label>
              <GlassSelect
                disabled={readOnly}
                value={cfg.capabilityId}
                onChange={(e) => setCfg((prev) => ({ ...prev, capabilityId: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-[#D1D5DB] rounded-lg bg-white focus:outline-none focus:border-[#2563EB] disabled:bg-[#F9FAFB]"
              >
                <option value="">请选择 AI 能力</option>
                {db.capabilities.map((cap) => (
                  <option key={cap.id} value={cap.id}>
                    {cap.name}（{cap.id}）
                  </option>
                ))}
              </GlassSelect>
            </div>

            {supportsTranslation && (
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-[#111827]">提示词自动翻译</div>
                  <div className="text-[11px] text-[#6B7280] mt-0.5">调用视觉模型前自动将中文提示词译为目标语言</div>
                </div>
                <div className="flex items-center gap-3">
                  {cfg.enableTranslation && (
                    <GlassSelect
                      disabled={readOnly}
                      value={cfg.targetLanguage || 'en'}
                      onChange={(e) => setCfg((prev) => ({ ...prev, targetLanguage: e.target.value }))}
                      className="px-2.5 py-1 text-xs border border-[#D1D5DB] rounded-md bg-white"
                    >
                      <option value="en">英文</option>
                      <option value="ja">日文</option>
                    </GlassSelect>
                  )}
                  <SwitchToggle
                    checked={cfg.enableTranslation}
                    disabled={readOnly}
                    onChange={(v) => setCfg((prev) => ({ ...prev, enableTranslation: v }))}
                  />
                </div>
              </div>
            )}

            {cfg.invalidatedParams && cfg.invalidatedParams.length > 0 && (
              <div className="px-3 py-2 rounded-lg bg-amber-50/70 border border-amber-200 text-amber-800 text-[11px] flex flex-wrap items-center gap-1.5">
                {cfg.invalidatedParams.map((k) => (
                  <span
                    key={k}
                    className="px-1.5 py-0.5 rounded bg-white border border-amber-200 font-medium"
                  >
                    「{getParamDisplayLabel(k)}」参数已失效
                  </span>
                ))}
              </div>
            )}

            {hasAnyVisibleParam ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                {capCat === 'text' && visibleTextParams.temperature && (() => {
                  const locked = isParamLocked('temperature');
                  const lockedVal = Number(paramGov('temperature').effectiveValue ?? cfg.temperature ?? 0.7);
                  const currentVal = locked ? lockedVal : (cfg.temperature ?? 0.7);
                  return (
                    <div className={`border rounded-lg p-3 space-y-2 ${locked ? 'bg-amber-50/40 border-amber-200' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium text-[#374151] inline-flex items-center gap-1">
                          采样温度 (temperature)
                          {locked && <Lock className="w-3 h-3 text-amber-600" />}
                        </span>
                        <span className="font-mono text-[#2563EB] tabular-nums">{currentVal.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={2}
                        step={0.1}
                        disabled={readOnly || locked}
                        value={currentVal}
                        onChange={(e) => setCfg((p) => ({ ...p, temperature: Number(e.target.value) }))}
                        className="w-full accent-[#2563EB] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                    </div>
                  );
                })()}

                {capCat === 'text' && visibleTextParams.top_p && (() => {
                  const locked = isParamLocked('top_p');
                  const lockedVal = Number(paramGov('top_p').effectiveValue ?? cfg.topP ?? 0.9);
                  const currentVal = locked ? lockedVal : (cfg.topP ?? 0.9);
                  return (
                    <div className={`border rounded-lg p-3 space-y-2 ${locked ? 'bg-amber-50/40 border-amber-200' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium text-[#374151] inline-flex items-center gap-1">
                          核采样 (top_p)
                          {locked && <Lock className="w-3 h-3 text-amber-600" />}
                        </span>
                        <span className="font-mono text-[#2563EB] tabular-nums">{currentVal.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        disabled={readOnly || locked}
                        value={currentVal}
                        onChange={(e) => setCfg((p) => ({ ...p, topP: Number(e.target.value) }))}
                        className="w-full accent-[#2563EB] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                    </div>
                  );
                })()}

                {capCat === 'text' && visibleTextParams.max_tokens && (() => {
                  const locked = isParamLocked('max_tokens');
                  const lockedVal = Number(paramGov('max_tokens').effectiveValue ?? cfg.maxTokens ?? 2048);
                  const currentVal = locked ? lockedVal : (cfg.maxTokens ?? 2048);
                  return (
                    <div className={`border rounded-lg p-3 space-y-1.5 ${locked ? 'bg-amber-50/40 border-amber-200' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
                      <label className="flex items-center justify-between text-xs font-medium text-[#374151]">
                        <span className="inline-flex items-center gap-1">
                          最大输出长度 (max_tokens)
                          {locked && <Lock className="w-3 h-3 text-amber-600" />}
                        </span>
                        {locked && <span className="text-[10px] text-amber-700">模型锁定</span>}
                      </label>
                      <input
                        type="number"
                        step={128}
                        min={128}
                        max={16384}
                        disabled={readOnly || locked}
                        value={currentVal}
                        onChange={(e) => setCfg((p) => ({ ...p, maxTokens: Number(e.target.value) }))}
                        className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded-md bg-white tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                  );
                })()}

                {capCat === 'img' && visibleImgParams.size && (
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 space-y-1.5">
                    <label className="block text-xs font-medium text-[#374151]">输出尺寸 (size)</label>
                    <GlassSelect
                      disabled={readOnly}
                      value={cfg.imageSize || '1024x1024'}
                      onChange={(e) => setCfg((p) => ({ ...p, imageSize: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded-md bg-white"
                    >
                      <option value="1024x1024">1024 × 1024</option>
                      <option value="1024x1792">1024 × 1792 (竖版)</option>
                      <option value="1792x1024">1792 × 1024 (横版)</option>
                      <option value="2048x2048">2048 × 2048 (高清)</option>
                    </GlassSelect>
                  </div>
                )}

                {capCat === 'img' && visibleImgParams.max_images && (
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#374151]">连续出图张数</span>
                      <span className="font-mono text-[#2563EB] tabular-nums">{cfg.maxImages ?? 1} 张</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={8}
                      step={1}
                      disabled={readOnly}
                      value={cfg.maxImages ?? 1}
                      onChange={(e) => setCfg((p) => ({ ...p, maxImages: Number(e.target.value) }))}
                      className="w-full accent-[#2563EB] cursor-pointer"
                    />
                  </div>
                )}

                {capCat === 'img' && visibleImgParams.watermark && (
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 flex items-center justify-between">
                    <span className="text-xs font-medium text-[#374151]">成品叠加水印</span>
                    <SwitchToggle
                      checked={Boolean(cfg.watermark)}
                      disabled={readOnly}
                      onChange={(v) => setCfg((p) => ({ ...p, watermark: v }))}
                    />
                  </div>
                )}

                {capCat === 'audio' && visibleAudioParams.voice && (
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 space-y-1.5">
                    <label className="block text-xs font-medium text-[#374151]">音色 (voice)</label>
                    <GlassSelect
                      disabled={readOnly}
                      value={cfg.voice || 'nova'}
                      onChange={(e) => setCfg((p) => ({ ...p, voice: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded-md bg-white"
                    >
                      {['alloy', 'echo', 'nova', 'shimmer', 'onyx'].map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </GlassSelect>
                  </div>
                )}

                {capCat === 'audio' && visibleAudioParams.speed && (
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#374151]">语速倍率</span>
                      <span className="font-mono text-[#2563EB] tabular-nums">{(cfg.audioSpeed ?? 1.0).toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      disabled={readOnly}
                      value={cfg.audioSpeed ?? 1.0}
                      onChange={(e) => setCfg((p) => ({ ...p, audioSpeed: Number(e.target.value) }))}
                      className="w-full accent-[#2563EB] cursor-pointer"
                    />
                  </div>
                )}

                {capCat === 'audio' && visibleAudioParams.response_format && (
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 space-y-1.5">
                    <label className="block text-xs font-medium text-[#374151]">音频格式</label>
                    <GlassSelect
                      disabled={readOnly}
                      value={cfg.audioFormat || 'mp3'}
                      onChange={(e) => setCfg((p) => ({ ...p, audioFormat: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded-md bg-white"
                    >
                      {['mp3', 'wav', 'opus', 'flac'].map((fmt) => (
                        <option key={fmt} value={fmt}>
                          {fmt.toUpperCase()}
                        </option>
                      ))}
                    </GlassSelect>
                  </div>
                )}

                {capCat === 'video' && visibleVideoParams.duration && (
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 space-y-1.5">
                    <label className="block text-xs font-medium text-[#374151]">生成时长</label>
                    <GlassSelect
                      disabled={readOnly}
                      value={String(cfg.videoDuration ?? 5)}
                      onChange={(e) => setCfg((p) => ({ ...p, videoDuration: Number(e.target.value) }))}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded-md bg-white"
                    >
                      <option value="5">5 秒</option>
                      <option value="10">10 秒</option>
                      <option value="15">15 秒</option>
                    </GlassSelect>
                  </div>
                )}

                {capCat === 'video' && visibleVideoParams.resolution && (
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 space-y-1.5">
                    <label className="block text-xs font-medium text-[#374151]">清晰度</label>
                    <GlassSelect
                      disabled={readOnly}
                      value={cfg.videoResolution || '1080p'}
                      onChange={(e) => setCfg((p) => ({ ...p, videoResolution: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded-md bg-white"
                    >
                      <option value="720p">720p</option>
                      <option value="1080p">1080p</option>
                      <option value="4k">4K</option>
                    </GlassSelect>
                  </div>
                )}

                {capCat === 'video' && visibleVideoParams.aspect_ratio && (
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 space-y-1.5">
                    <label className="block text-xs font-medium text-[#374151]">画幅比例</label>
                    <GlassSelect
                      disabled={readOnly}
                      value={cfg.videoAspectRatio || '16:9'}
                      onChange={(e) => setCfg((p) => ({ ...p, videoAspectRatio: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded-md bg-white"
                    >
                      {['16:9', '9:16', '1:1', '21:9'].map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </GlassSelect>
                  </div>
                )}

                {capCat === 'video' && visibleVideoParams.fps && (
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 space-y-1.5">
                    <label className="block text-xs font-medium text-[#374151]">输出帧率</label>
                    <GlassSelect
                      disabled={readOnly}
                      value={String(cfg.videoFps ?? 24)}
                      onChange={(e) => setCfg((p) => ({ ...p, videoFps: Number(e.target.value) }))}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded-md bg-white"
                    >
                      <option value="24">24 FPS</option>
                      <option value="30">30 FPS</option>
                    </GlassSelect>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-[#F9FAFB] border border-[#E5E7EB] text-xs text-[#6B7280]">
                当前能力未开放额外可调参数，可在 AI 能力中心勾选需要暴露的参数项。
              </div>
            )}
          </section>

          {/* Card 3: 应用输入字段 */}
          <section className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FormInput className="w-4 h-4 text-[#2563EB]" />
                <h3 className="text-[13px] font-semibold text-[#111827]">应用输入字段</h3>
                <span className="text-[11px] text-[#6B7280]">配置后将在预览与业务端自动生成表单</span>
              </div>
              {!readOnly && (
                <button
                  type="button"
                  onClick={openAddField}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#2563EB] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加字段
                </button>
              )}
            </div>

            {inputFields.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-4 py-4 text-center text-xs text-[#6B7280]">
                暂未配置自定义字段，将默认使用主输入框 <span className="font-mono text-[#374151]">{'{{user_input}}'}</span>
              </div>
            ) : (
              <div className="divide-y divide-[#F3F4F6] border border-[#E5E7EB] rounded-lg overflow-hidden">
                {inputFields.map((f) => (
                  <div key={f.id} className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB]">
                        {`{{input.${f.key}}}`}
                      </span>
                      <span className="font-medium text-[#111827] truncate">{f.label}</span>
                      <span className="text-[11px] text-[#6B7280]">
                        {f.type === 'text' ? '单行文本' : f.type === 'textarea' ? '多行文本' : f.type === 'select' ? '下拉选项' : '数字'}
                      </span>
                      {f.required && <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FEF2F2] text-[#DC2626]">必填</span>}
                    </div>
                    {!readOnly && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => insertToken(`{{input.${f.key}}}`)}
                          className="text-[#2563EB] hover:underline cursor-pointer"
                        >
                          插入模板
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditField(f)}
                          className="text-[#4B5563] hover:text-[#111827] cursor-pointer"
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => removeField(f.id)}
                          className="text-[#DC2626] hover:text-[#B91C1C] cursor-pointer"
                        >
                          删除
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Card 4: 提示词编排 */}
          <section className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#2563EB]" />
                <h3 className="text-[13px] font-semibold text-[#111827]">提示词编排</h3>
              </div>
              <GlassSelect
                disabled={readOnly}
                value={cfg.promptPresetId}
                onChange={(e) => setCfg((prev) => ({ ...prev, promptPresetId: e.target.value }))}
                className="px-2.5 py-1 text-xs border border-[#D1D5DB] rounded-md bg-white text-[#374151] disabled:bg-[#F9FAFB]"
              >
                <option value="">不使用提示词预设</option>
                {db.presets
                  .filter((p) => p.category === 'general' || p.category === capCat)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      预设：{p.name}
                    </option>
                  ))}
              </GlassSelect>
            </div>

            {selectedPreset && (
              <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3.5 py-2.5 text-xs">
                <div className="text-[11px] font-medium text-[#475569] mb-1">
                  已选预设「{selectedPreset.name}」
                </div>
                <div className="text-[#64748B] line-clamp-2">{selectedPreset.content}</div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#6B7280] mr-1">插入变量：</span>
                {(capCat === 'text' ? ['{{user_input}}', '{{sys.date}}', '{{sys.user}}'] : ['{{user_input}}']).map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    disabled={readOnly}
                    onClick={() => insertToken(tok)}
                    className="px-2 py-0.5 font-mono text-[11px] bg-[#F3F4F6] hover:bg-[#EFF6FF] hover:text-[#2563EB] rounded-md cursor-pointer disabled:opacity-50"
                  >
                    {tok}
                  </button>
                ))}
                {inputFields.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    disabled={readOnly}
                    onClick={() => insertToken(`{{input.${f.key}}}`)}
                    className="px-2 py-0.5 font-mono text-[11px] bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE] rounded-md cursor-pointer disabled:opacity-50"
                  >
                    {`{{input.${f.key}}}`}
                  </button>
                ))}
                {capCat === 'text' &&
                  businessFields.map((bf, idx) => (
                    <button
                      key={`${bf.bizName}-${bf.field}-${idx}`}
                      type="button"
                      disabled={readOnly}
                      onClick={() => insertToken(`{{biz.${bf.field}}}`)}
                      title={`${bf.bizName} · ${bf.meaning}`}
                      className="px-2 py-0.5 font-mono text-[11px] bg-white border border-[#D1D5DB] hover:border-[#2563EB] hover:text-[#2563EB] rounded-md cursor-pointer disabled:opacity-50"
                    >
                      {`{{biz.${bf.field}}}`}
                    </button>
                  ))}
              </div>

              <textarea
                rows={6}
                disabled={readOnly}
                value={cfg.promptTemplate}
                onChange={(e) => setCfg((prev) => ({ ...prev, promptTemplate: e.target.value }))}
                placeholder="编写提示词模板，点击上方标签快速插入变量..."
                className={`w-full px-3.5 py-2.5 font-mono text-xs leading-relaxed border rounded-lg focus:outline-none focus:border-[#2563EB] disabled:bg-[#F9FAFB] ${
                  hasDisallowedNonTextVars ? 'border-red-400 bg-red-50/30' : 'border-[#D1D5DB]'
                }`}
              />

              {hasDisallowedNonTextVars && (
                <p className="text-xs text-red-600">非文本能力暂不支持系统或业务变量，请仅使用 {'{{user_input}}'} 或自定义输入字段。</p>
              )}
            </div>
          </section>
        </div>

        {/* 右侧：实时调试与预览台 */}
        <div className="xl:col-span-5 bg-white border border-[#E5E7EB] rounded-xl overflow-hidden sticky top-4">
          <div className="px-5 py-4 border-b border-[#E5E7EB] bg-[#F8FAFC] flex items-center gap-3">
            <AppThumb iconUrl={iconUrl} name={name || '应用'} fallbackKey={capCat} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-[#111827] truncate">{name || '预览'}</div>
              <div className="text-xs text-[#6B7280] truncate">{desc || '调试预览'}</div>
            </div>
          </div>

          <div className="p-5 space-y-4 text-xs">
            {/* 动态渲染自定义输入字段 */}
            {inputFields.length > 0 && (
              <div className="space-y-3">
                {inputFields.map((f) => (
                  <div key={f.id}>
                    <label className="block text-[#374151] font-medium mb-1">
                      {f.label} {f.required && <span className="text-[#DC2626]">*</span>}
                    </label>
                    {f.type === 'select' ? (
                      <GlassSelect
                        value={fieldValues[f.key] ?? f.defaultValue ?? ''}
                        onChange={(e) => setFieldValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                        className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                      >
                        {(f.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </GlassSelect>
                    ) : f.type === 'textarea' ? (
                      <textarea
                        rows={2}
                        value={fieldValues[f.key] ?? ''}
                        placeholder={f.placeholder}
                        onChange={(e) => setFieldValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                        className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg focus:outline-none focus:border-[#2563EB]"
                      />
                    ) : (
                      <input
                        type={f.type === 'number' ? 'number' : 'text'}
                        value={fieldValues[f.key] ?? ''}
                        placeholder={f.placeholder}
                        onChange={(e) => setFieldValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                        className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg focus:outline-none focus:border-[#2563EB]"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            <div>
              <label className="block text-[#374151] font-medium mb-1">输入内容</label>
              <textarea
                rows={3}
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                placeholder="输入测试内容..."
                className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            {/* 可折叠请求预览 */}
            <div className="border border-[#E5E7EB] rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => setShowRequestPreview((v) => !v)}
                className="w-full px-3 py-2 bg-[#F9FAFB] flex items-center justify-between text-[11px] font-medium text-[#4B5563] cursor-pointer"
              >
                <span>查看最终组装提示词</span>
                {showRequestPreview ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
              {showRequestPreview && (
                <div className="p-3 bg-white border-t border-[#E5E7EB] space-y-2 text-[11px] font-mono text-[#334155]">
                  {assembledPreview.systemPrompt && (
                    <div className="p-2 rounded bg-[#F8FAFC] border border-[#E2E8F0]">
                      <span className="text-[#2563EB] mr-1">[System]</span>
                      {assembledPreview.systemPrompt}
                    </div>
                  )}
                  <div className="p-2 rounded bg-[#F8FAFC] border border-[#E2E8F0] whitespace-pre-wrap max-h-32 overflow-y-auto">
                    {assembledPreview.finalPrompt}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={testing}
              onClick={handleDryRun}
              className="w-full py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-medium rounded-lg inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              {testing ? '生成中...' : '运行测试'}
            </button>

            {/* 输出结果区 */}
            <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-4 min-h-[200px] flex flex-col">
              <div className="flex items-center justify-between text-[11px] text-[#6B7280] pb-2 border-b border-[#E5E7EB]">
                <span className="font-medium text-[#374151]">运行结果</span>
                {testResult && (
                  <div className="flex items-center gap-2">
                    <span className={`font-mono tabular-nums ${testResult.blocked ? 'text-[#DC2626]' : 'text-[#059669]'}`}>
                      {testResult.latencyMs}ms
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(testResult.output);
                          setCopiedOutput(true);
                          setTimeout(() => setCopiedOutput(false), 1500);
                        } catch {
                          toast.success('已复制结果');
                        }
                      }}
                      className="text-[#4B5563] hover:text-[#111827] inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      {copiedOutput ? <Check className="w-3 h-3 text-[#059669]" /> : <Copy className="w-3 h-3" />}
                      复制
                    </button>
                    {!testResult.blocked && db.datasets.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          flowTaskToDataset(testResult.taskId, db.datasets[0].id, { output: testResult.output, quality: 'gold' });
                          toast.success(`已沉淀至数据集「${db.datasets[0].name}」`);
                        }}
                        className="text-[#2563EB] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        <Database className="w-3 h-3" />
                        加入数据集
                      </button>
                    )}
                  </div>
                )}
              </div>

              {testResult?.guardrailNote && (
                <div
                  className={`mt-2.5 px-2.5 py-1.5 rounded text-[11px] flex items-center gap-1.5 ${
                    testResult.blocked
                      ? 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]'
                      : 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>{testResult.guardrailNote}</span>
                </div>
              )}

              {testResult?.isFallbackMock && (
                <div className="mt-2.5">
                  <DemoFallbackNotice reason={testResult.fallbackReason} channelName={testResult.channelName} />
                </div>
              )}

              {invokeError ? (
                <div className="mt-3">
                  <ModelInvokeErrorCard error={invokeError} />
                </div>
              ) : (
                <div className="pt-3 text-[#111827] whitespace-pre-wrap leading-relaxed flex-1">
                  {testResult ? (
                    <>
                      <div>{testResult.output}</div>
                      {testResult.mediaUrl && <MediaPreviewBlock mediaUrl={testResult.mediaUrl} category={capCat} />}
                    </>
                  ) : (
                    '填写上方字段并点击「运行测试」查看生成效果。'
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 添加/编辑应用输入字段弹窗 */}
      {fieldModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveField}
            className="bg-white border border-[#E5E7EB] rounded-xl w-full max-w-md shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#111827]">{editingFieldId ? '编辑输入字段' : '添加输入字段'}</span>
              <button type="button" onClick={() => setFieldModalOpen(false)} className="text-[#6B7280] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#374151] mb-1">
                    变量名 <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    value={fieldDraft.key}
                    onChange={(e) => setFieldDraft((d) => ({ ...d, key: e.target.value }))}
                    placeholder="如 platform"
                    className="w-full px-3 py-1.5 font-mono border border-[#D1D5DB] rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#374151] mb-1">
                    显示名称 <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    value={fieldDraft.label}
                    onChange={(e) => setFieldDraft((d) => ({ ...d, label: e.target.value }))}
                    placeholder="如 发布平台"
                    className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-md"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#374151] mb-1">字段类型</label>
                  <GlassSelect
                    value={fieldDraft.type}
                    onChange={(e) => setFieldDraft((d) => ({ ...d, type: e.target.value as AppInputField['type'] }))}
                    className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-md bg-white"
                  >
                    <option value="text">单行文本</option>
                    <option value="textarea">多行文本</option>
                    <option value="select">下拉选项</option>
                    <option value="number">数字</option>
                  </GlassSelect>
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="flex items-center gap-2 cursor-pointer text-[#374151]">
                    <SwitchToggle
                      checked={fieldDraft.required}
                      onChange={(v) => setFieldDraft((d) => ({ ...d, required: v }))}
                    />
                    <span>设为必填</span>
                  </label>
                </div>
              </div>
              {fieldDraft.type === 'select' && (
                <div>
                  <label className="block font-medium text-[#374151] mb-1">选项列表（每行一个）</label>
                  <textarea
                    rows={3}
                    value={fieldDraft.optionsText}
                    onChange={(e) => setFieldDraft((d) => ({ ...d, optionsText: e.target.value }))}
                    placeholder={'TikTok\n抖音\n小红书'}
                    className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-md"
                  />
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#374151] mb-1">默认值</label>
                  <input
                    value={fieldDraft.defaultValue}
                    onChange={(e) => setFieldDraft((d) => ({ ...d, defaultValue: e.target.value }))}
                    placeholder="选填"
                    className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#374151] mb-1">占位提示</label>
                  <input
                    value={fieldDraft.placeholder}
                    onChange={(e) => setFieldDraft((d) => ({ ...d, placeholder: e.target.value }))}
                    placeholder="输入提示文案"
                    className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-md"
                  />
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-[#F9FAFB] border-t border-[#E5E7EB] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFieldModalOpen(false)}
                className="px-3.5 py-1.5 text-xs border border-[#D1D5DB] rounded-md bg-white text-[#374151] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-medium bg-[#2563EB] text-white rounded-md hover:bg-[#1D4ED8] cursor-pointer"
              >
                确定
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 对话应用双栏配置与调试工作室（支持图标、知识库 RAG 检索、工具与 MCP）
// =========================================================================
function ChatAppStudioPanel({ app, onClose }: { app: ChatApp; onClose: () => void }) {
  const {
    db,
    runtimeMode,
    upsertChatApp,
    setAppAuthorizedBizLines,
    appendTask,
    recordGuardrailHits,
    dispatchTaskAlert,
  } = usePlatform();

  const syncedInitialBizIds = useMemo(
    () => db.businessLines.filter((b) => b.appIds.includes(app.id)).map((b) => b.id),
    [db.businessLines, app.id]
  );

  const [form, setForm] = useState<ChatApp>({
    ...app,
    iconUrl: app.iconUrl || DEFAULT_ICON_BY_KEY.chat,
    knowledgeBaseIds: app.knowledgeBaseIds || [],
    authorizedBizLines: syncedInitialBizIds.length > 0 ? syncedInitialBizIds : app.authorizedBizLines,
  });

  const [messages, setMessages] = useState<
    {
      role: 'user' | 'assistant';
      content: string;
      toolsUsed?: string[];
      ragSources?: string[];
      errorState?: InvokeErrorState;
      fallbackReason?: string;
    }[]
  >([
    {
      role: 'assistant',
      content: `你好，我是「${app.name}」，可以直接发送问题测试多轮对话与知识库检索效果。`,
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const textCapabilities = db.capabilities.filter((c) => c.category === 'text');
  const textPresets = db.presets.filter((p) => p.category === 'text' || p.category === 'general');
  const selectedCap = db.capabilities.find((c) => c.id === form.capabilityId);
  const chatBoundModel = useMemo(() => {
    if (!selectedCap?.baseModel) return undefined;
    const raw = db.models.find((m) => m.id === selectedCap.baseModel);
    return raw ? normalizeModelConfig(raw) : undefined;
  }, [db.models, selectedCap?.baseModel]);
  const chatModelReadiness = useMemo(
    () => getModelReadiness(chatBoundModel, db.channels, db.deployments),
    [chatBoundModel, db.channels, db.deployments]
  );
  const toolsNeedFunctionCalling =
    (form.enabledTools.length > 0 || form.enabledMCP.length > 0) &&
    chatBoundModel &&
    chatBoundModel.capabilities?.functionCalling === false;

  const handleApplyPreset = (presetId: string) => {
    const preset = db.presets.find((p) => p.id === presetId);
    setForm((f) => ({
      ...f,
      presetId,
      systemPrompt: preset ? preset.content : f.systemPrompt,
    }));
    if (preset) toast.success(`已载入预设「${preset.name}」`);
  };

  const handleSave = (nextStatus?: PublishStatus) => {
    if (!form.name.trim()) {
      toast.error('请填写应用名称');
      return;
    }
    if (!form.capabilityId) {
      toast.error('请选择文本对话能力');
      return;
    }
    const updated: ChatApp = { ...form, status: nextStatus ?? form.status };
    upsertChatApp(updated);
    setAppAuthorizedBizLines(updated.id, 'chat', updated.authorizedBizLines);
    setForm(updated);
    toast.success(
      nextStatus === 'published' ? '已保存并上架' : nextStatus === 'unpublished' ? '已保存并下架' : '配置已保存'
    );
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    if (!form.capabilityId) {
      toast.error('请先选择文本对话能力');
      return;
    }
    setInput('');
    setMessages((m) => [...m, { role: 'user', content: text }]);
    setSending(true);
    try {
      // 安全规则校验
      const guard = evaluateGuardrailRules(text, db.guardrailRules, 'text');
      if (guard.matchedRules.length > 0) recordGuardrailHits(guard.matchedRules.map((r) => r.id));
      if (guard.blocked) {
        const failedTask: TaskRecord = {
          id: `TSK-${Date.now().toString().slice(-8)}`,
          createTime: nowStr(),
          appType: 'chat',
          appId: form.id,
          appName: form.name,
          businessLine: '平台调试',
          status: 'failed',
          errorCode: 'ERR_CONTENT_POLICY',
          errorMessage: guard.blockReason || '内容命中合规拦截规则',
          durationMs: 42,
          inputSummary: text.slice(0, 80),
          modelId: selectedCap?.baseModel,
        };
        appendTask(failedTask);
        dispatchTaskAlert(failedTask);
        setMessages((m) => [
          ...m,
          { role: 'assistant', content: `该消息命中安全规则已被拦截：${guard.blockReason}` },
        ]);
        return;
      }

      // 知识库 RAG 真实关键词检索
      const mountedKbs = db.knowledgeBases.filter((kb) => (form.knowledgeBaseIds || []).includes(kb.id));
      const matchedDocs: { title: string; snippet: string }[] = [];
      const queryTerms = text
        .toLowerCase()
        .split(/[\s,，。？！?]+/)
        .filter((w) => w.length >= 2);
      for (const kb of mountedKbs) {
        for (const doc of kb.docs) {
          const hay = `${doc.title} ${doc.content} ${doc.tags.join(' ')}`.toLowerCase();
          if (queryTerms.length === 0 || queryTerms.some((t) => hay.includes(t)) || hay.includes(text.toLowerCase().slice(0, 4))) {
            matchedDocs.push({ title: `${kb.name} / ${doc.title}`, snippet: doc.content });
          }
        }
      }

      const attachedNames = [
        ...form.enabledTools.map((id) => AVAILABLE_TOOLS.find((t) => t.id === id)?.label || id),
        ...form.enabledMCP.map((id) => AVAILABLE_MCP.find((m) => m.id === id)?.label || id),
      ];
      const res = await executeAppDryRun(runtimeMode, {
        appType: 'chat',
        appId: form.id,
        appName: form.name,
        capabilityId: form.capabilityId,
        modelId: selectedCap?.baseModel,
        userInput: guard.sanitizedText,
        promptPreview: guard.sanitizedText,
        systemPrompt: form.systemPrompt,
        enabledTools: attachedNames,
        ragSnippets: matchedDocs.map((d) => `${d.title}: ${d.snippet}`),
        overrides: { temperature: form.temperature, max_tokens: form.maxTokens },
        demoDb: db,
      });
      appendTask(res.task);
      const nextCount = form.conversations + 1;
      setForm((f) => ({ ...f, conversations: nextCount }));
      upsertChatApp({ ...form, conversations: nextCount });
      setMessages((m) => [
        ...m,
        {
          role: 'assistant',
          content: res.output,
          toolsUsed: attachedNames.length > 0 ? attachedNames : undefined,
          ragSources: matchedDocs.length > 0 ? matchedDocs.map((d) => d.title) : undefined,
          fallbackReason: res.isFallbackMock ? res.fallbackReason : undefined,
        },
      ]);
    } catch (err) {
      if (err instanceof ProductionInvokeError) {
        if (err.task) appendTask(err.task);
        setMessages((m) => [
          ...m,
          {
            role: 'assistant',
            content: '',
            errorState: { message: err.message, taskId: err.taskId, errorCode: err.errorCode },
          },
        ]);
        toast.error(err.taskId ? `对话调用失败（任务 ID: ${err.taskId}）` : err.message);
      } else {
        const msg = err instanceof Error ? err.message : '对话调用失败';
        setMessages((m) => [...m, { role: 'assistant', content: '', errorState: { message: msg } }]);
        toast.error(msg);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E5E7EB] rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[#E5E7EB] rounded-lg text-[#4B5563] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回
          </button>
          <AppThumb iconUrl={form.iconUrl} name={form.name} fallbackKey="chat" />
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">{form.name}</h2>
            <p className="text-[11px] text-[#6B7280] font-mono">{form.id}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleSave()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs border border-[#D1D5DB] rounded-lg bg-white text-[#374151] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            保存
          </button>
          <button
            type="button"
            onClick={() => handleSave(form.status === 'published' ? 'unpublished' : 'published')}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-[#2563EB] text-white rounded-lg hover:bg-[#1D4ED8] cursor-pointer"
          >
            <Rocket className="w-3.5 h-3.5" />
            {form.status === 'published' ? '保存并下架' : '保存并上架'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 space-y-4 text-xs">
          {/* 基础信息与图标 */}
          <section className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-4">
            <h3 className="text-[13px] font-semibold text-[#111827]">基础信息</h3>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              <div className="md:col-span-5">
                <label className="block font-medium text-[#374151] mb-2">应用图标</label>
                <AppIconPicker
                  value={form.iconUrl || DEFAULT_ICON_BY_KEY.chat}
                  onChange={(url) => setForm((f) => ({ ...f, iconUrl: url }))}
                  compact
                />
              </div>
              <div className="md:col-span-7 space-y-3">
                <div>
                  <label className="block font-medium text-[#374151] mb-1">应用名称</label>
                  <input
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#374151] mb-1">应用描述</label>
                  <input
                    value={form.desc}
                    onChange={(e) => setForm((f) => ({ ...f, desc: e.target.value }))}
                    className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 能力与人设 */}
          <section className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-[13px] font-semibold text-[#111827]">能力与提示词</h3>
              {chatBoundModel && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded bg-[#F3F4F6] text-[#374151]">
                  <ProviderIcon provider={chatBoundModel.provider} size={13} />
                  <span>底模：{chatBoundModel.id}</span>
                </span>
              )}
            </div>
            {selectedCap && !chatModelReadiness.ready && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-start gap-2">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  <strong className="font-medium">前置链路未就绪：</strong>
                  {chatModelReadiness.reason}。{chatModelReadiness.suggestion}
                </span>
              </div>
            )}
            {toolsNeedFunctionCalling && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-start gap-2">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  当前已挂载内置工具或 MCP 连接器，但底模 <span className="font-mono">{chatBoundModel?.id}</span> 在模型配置中未启用 Function Calling 能力，运行时可能无法触发工具调用。
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1">
                <label className="block font-medium text-[#374151] mb-1">文本对话能力</label>
                <GlassSelect
                  value={form.capabilityId}
                  onChange={(e) => setForm((f) => ({ ...f, capabilityId: e.target.value }))}
                  className="w-full px-2.5 py-2 border border-[#D1D5DB] rounded-lg bg-white"
                >
                  <option value="">选择文本能力</option>
                  {textCapabilities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </GlassSelect>
              </div>
              {(() => {
                const tempGov = getCapabilityParamGovernanceState(chatBoundModel, selectedCap, 'temperature');
                if (tempGov.status === 'hidden') return null;
                const tempLocked = tempGov.status === 'locked';
                const val = tempLocked ? Number(tempGov.effectiveValue ?? form.temperature) : form.temperature;
                return (
                  <div className={`border rounded-lg px-3 py-2 ${tempLocked ? 'bg-amber-50/40 border-amber-200' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#374151] font-medium inline-flex items-center gap-1">
                        采样温度
                        {tempLocked && <Lock className="w-3 h-3 text-amber-600" />}
                      </span>
                      <span className="font-mono text-[#2563EB]">{val.toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.1}
                      disabled={tempLocked}
                      value={val}
                      onChange={(e) => setForm((f) => ({ ...f, temperature: Number(e.target.value) }))}
                      className="w-full accent-[#2563EB] disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                );
              })()}
              {(() => {
                const maxGov = getCapabilityParamGovernanceState(chatBoundModel, selectedCap, 'max_tokens');
                if (maxGov.status === 'hidden') return null;
                const maxLocked = maxGov.status === 'locked';
                const val = maxLocked ? Number(maxGov.effectiveValue ?? form.maxTokens) : form.maxTokens;
                return (
                  <div>
                    <label className="flex items-center justify-between font-medium text-[#374151] mb-1">
                      <span className="inline-flex items-center gap-1">
                        最大回复 Tokens
                        {maxLocked && <Lock className="w-3 h-3 text-amber-600" />}
                      </span>
                      {maxLocked && <span className="text-[10px] text-amber-700">模型锁定</span>}
                    </label>
                    <input
                      type="number"
                      step={256}
                      min={256}
                      max={16384}
                      disabled={maxLocked}
                      value={val}
                      onChange={(e) => setForm((f) => ({ ...f, maxTokens: Number(e.target.value) }))}
                      className="w-full px-2.5 py-2 border border-[#D1D5DB] rounded-lg tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                );
              })()}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="font-medium text-[#374151]">系统提示词</label>
                <GlassSelect
                  value={form.presetId}
                  onChange={(e) => handleApplyPreset(e.target.value)}
                  className="px-2.5 py-1 text-[11px] border border-[#D1D5DB] rounded-md bg-white text-[#374151]"
                >
                  <option value="">载入提示词预设</option>
                  {textPresets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </GlassSelect>
              </div>
              <textarea
                rows={4}
                value={form.systemPrompt}
                onChange={(e) => setForm((f) => ({ ...f, systemPrompt: e.target.value }))}
                className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </section>

          {/* 知识库 RAG、工具、业务线 */}
          <section className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-4">
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-[13px] text-[#111827] mb-2">
                <BookOpen className="w-4 h-4 text-[#2563EB]" />
                <span>挂载知识库</span>
              </div>
              {db.knowledgeBases.length === 0 ? (
                <div className="text-[#6B7280] bg-[#F9FAFB] rounded-lg p-3">暂无知识库，可在「数据管理」中创建。</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {db.knowledgeBases.map((kb) => {
                    const checked = (form.knowledgeBaseIds || []).includes(kb.id);
                    return (
                      <label
                        key={kb.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors ${
                          checked ? 'border-[#2563EB] bg-[#EFF6FF]/60' : 'border-[#E5E7EB] hover:bg-[#F9FAFB]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[#111827] truncate">{kb.name}</div>
                          <div className="text-[11px] text-[#6B7280]">{kb.docs.length} 篇文档</div>
                        </div>
                        <SwitchToggle
                          checked={checked}
                          onChange={(v) =>
                            setForm((f) => ({
                              ...f,
                              knowledgeBaseIds: v
                                ? [...(f.knowledgeBaseIds || []), kb.id]
                                : (f.knowledgeBaseIds || []).filter((id) => id !== kb.id),
                            }))
                          }
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#F3F4F6]">
              <div>
                <div className="flex items-center gap-1.5 font-medium text-[#374151] mb-2">
                  <Wrench className="w-3.5 h-3.5 text-[#6B7280]" />
                  <span>内置工具</span>
                </div>
                <div className="space-y-2">
                  {AVAILABLE_TOOLS.map((t) => {
                    const checked = form.enabledTools.includes(t.id);
                    return (
                      <div key={t.id} className="flex items-center justify-between py-1">
                        <div>
                          <div className="text-[#111827] font-medium">{t.label}</div>
                          <div className="text-[11px] text-[#6B7280]">{t.desc}</div>
                        </div>
                        <SwitchToggle
                          checked={checked}
                          onChange={(v) =>
                            setForm((f) => ({
                              ...f,
                              enabledTools: v ? [...f.enabledTools, t.id] : f.enabledTools.filter((id) => id !== t.id),
                            }))
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1.5 font-medium text-[#374151] mb-2">
                  <Sparkles className="w-3.5 h-3.5 text-[#6B7280]" />
                  <span>MCP 连接器</span>
                </div>
                <div className="space-y-2">
                  {AVAILABLE_MCP.map((m) => {
                    const checked = form.enabledMCP.includes(m.id);
                    return (
                      <div key={m.id} className="flex items-center justify-between py-1">
                        <div>
                          <div className="text-[#111827] font-medium">{m.label}</div>
                          <div className="text-[11px] text-[#6B7280]">{m.desc}</div>
                        </div>
                        <SwitchToggle
                          checked={checked}
                          onChange={(v) =>
                            setForm((f) => ({
                              ...f,
                              enabledMCP: v ? [...f.enabledMCP, m.id] : f.enabledMCP.filter((id) => id !== m.id),
                            }))
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#F3F4F6]">
              <div className="font-medium text-[#374151] mb-2">授权业务线</div>
              <div className="flex flex-wrap gap-2">
                {db.businessLines.map((biz) => {
                  const checked = form.authorizedBizLines.includes(biz.id);
                  return (
                    <button
                      key={biz.id}
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          authorizedBizLines: checked
                            ? f.authorizedBizLines.filter((id) => id !== biz.id)
                            : [...f.authorizedBizLines, biz.id],
                        }))
                      }
                      className={`px-3 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                        checked
                          ? 'bg-[#EFF6FF] border-[#2563EB] text-[#2563EB] font-medium'
                          : 'bg-white border-[#D1D5DB] text-[#4B5563] hover:bg-[#F9FAFB]'
                      }`}
                    >
                      {biz.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* 右侧：对话调试窗口 */}
        <div className="xl:col-span-5 bg-white border border-[#E5E7EB] rounded-xl flex flex-col h-[620px] overflow-hidden sticky top-4">
          <div className="px-4 py-3 border-b border-[#E5E7EB] bg-[#F8FAFC] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <AppThumb iconUrl={form.iconUrl} name={form.name} fallbackKey="chat" />
              <span className="font-semibold text-[#111827]">对话预览</span>
            </div>
            <button
              type="button"
              onClick={() => setMessages([{ role: 'assistant', content: `会话已重置，请发送问题测试「${form.name}」。` }])}
              className="text-[#6B7280] hover:text-[#111827] cursor-pointer"
            >
              清空对话
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F9FAFB] text-xs">
            {messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {msg.errorState ? (
                  <div className="max-w-[92%] w-full">
                    <ModelInvokeErrorCard error={msg.errorState} compact />
                  </div>
                ) : (
                  <div
                    className={`max-w-[85%] rounded-xl px-3.5 py-2.5 whitespace-pre-wrap leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-white border border-[#E5E7EB] text-[#111827]'
                    }`}
                  >
                    {msg.ragSources && msg.ragSources.length > 0 && (
                      <div className="mb-2 pb-1.5 border-b border-[#F3F4F6] text-[10px] text-[#059669]">
                        引用知识库：{msg.ragSources.join('、')}
                      </div>
                    )}
                    {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                      <div className="mb-2 pb-1.5 border-b border-[#F3F4F6] text-[10px] font-mono text-[#2563EB]">
                        调用工具：{msg.toolsUsed.join(' · ')}
                      </div>
                    )}
                    {msg.fallbackReason && (
                      <div className="mb-2">
                        <DemoFallbackNotice reason={msg.fallbackReason} />
                      </div>
                    )}
                    {msg.content}
                  </div>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleSend} className="p-3 border-t border-[#E5E7EB] bg-white flex items-center gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入消息，回车发送..."
              className="flex-1 px-3 py-2 text-xs border border-[#D1D5DB] rounded-lg focus:outline-none focus:border-[#2563EB]"
            />
            <button
              type="submit"
              disabled={sending}
              className="px-4 py-2 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              发送
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
