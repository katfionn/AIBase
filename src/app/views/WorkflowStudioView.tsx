import React, { useCallback, useMemo, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  addEdge,
  useNodesState,
  useEdgesState,
  MarkerType,
  ConnectionLineType,
  type Node,
  type Edge,
  type Connection,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft,
  Save,
  Play,
  Rocket,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Plus,
  Zap,
  Cpu,
  Boxes,
  GitBranch,
  Database,
  Flag,
  Clock,
  Webhook,
  Sliders,
  History,
  Building2,
  Workflow as WorkflowIcon,
  X,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import type {
  WorkflowApp,
  WorkflowExecutionRecord,
  WorkflowExecutionStep,
  CapabilityCategory,
} from '../types/platform';
import {
  validateConnection,
  validateWorkflowGraph,
  topologicalSort,
  getUpstreamVariableGroups,
} from '../utils/dagValidator';
import { formatDateTime } from '../utils/formatDate';
import { GlassSelect } from '../components/obsidian/GlassSelect';

/** 安全模板变量渲染：替换 {{user_input}} 及 {{nodeId.field}} */
function renderWorkflowTemplate(
  template: string,
  userInput: string,
  contextMap: Record<string, Record<string, any>>
): string {
  if (!template) return '';
  let result = template.replace(/\{\{\s*user_input\s*\}\}/g, userInput);
  result = result.replace(/\{\{\s*([a-zA-Z0-9_-]+)\.([a-zA-Z0-9_]+)\s*\}\}/g, (match, nodeId, field) => {
    const val = contextMap[nodeId]?.[field];
    if (val === undefined || val === null) return match;
    if (Array.isArray(val)) return val.join(', ');
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  });
  return result;
}

/** 安全条件分支求值器（无 eval，支持 .length 比较、.includes(...)、=== / !==） */
function evaluateConditionExpression(
  rawExpr: string,
  userInput: string,
  contextMap: Record<string, Record<string, any>>
): { matched: boolean; resolvedValue: string; rule: string } {
  const expr = (rawExpr || '').trim();
  if (!expr) return { matched: true, resolvedValue: '', rule: 'default(empty)' };

  const resolveOperand = (token: string): string => {
    const t = token.trim();
    if (/^\{\{.*\}\}$/.test(t)) {
      return renderWorkflowTemplate(t, userInput, contextMap);
    }
    return renderWorkflowTemplate(t, userInput, contextMap);
  };

  // 1. {{var}}.length (> | >= | < | <= | === | == | !== | !=) N
  const lenMatch = expr.match(/^(.+?)\.length\s*(>=|<=|===|!==|==|!=|>|<)\s*(\d+)$/);
  if (lenMatch) {
    const val = resolveOperand(lenMatch[1]);
    const op = lenMatch[2];
    const target = Number(lenMatch[3]);
    const len = val.length;
    const matched =
      op === '>' ? len > target :
      op === '>=' ? len >= target :
      op === '<' ? len < target :
      op === '<=' ? len <= target :
      op === '===' || op === '==' ? len === target :
      len !== target;
    return { matched, resolvedValue: `len=${len}`, rule: `length ${op} ${target}` };
  }

  // 2. {{var}}.includes("keyword") 或 includes('keyword')
  const incMatch = expr.match(/^(.+?)\.includes\(\s*['"](.+?)['"]\s*\)$/);
  if (incMatch) {
    const val = resolveOperand(incMatch[1]);
    const kw = incMatch[2];
    return { matched: val.includes(kw), resolvedValue: val.slice(0, 40), rule: `includes("${kw}")` };
  }

  // 3. {{var}} (=== | == | !== | !=) "value"
  const eqMatch = expr.match(/^(.+?)\s*(===|!==|==|!=)\s*['"](.*?)['"]$/);
  if (eqMatch) {
    const val = resolveOperand(eqMatch[1]);
    const op = eqMatch[2];
    const target = eqMatch[3];
    const matched = op === '===' || op === '==' ? val === target : val !== target;
    return { matched, resolvedValue: val.slice(0, 40), rule: `${op} "${target}"` };
  }

  // 4. 布尔/非空兜底
  const rendered = resolveOperand(expr);
  if (rendered.toLowerCase() === 'false' || rendered === '0') {
    return { matched: false, resolvedValue: rendered, rule: 'boolean(false)' };
  }
  return { matched: rendered.trim().length > 0, resolvedValue: rendered.slice(0, 40), rule: 'truthy' };
}

interface WorkflowStudioViewProps {
  workflow: WorkflowApp;
  onClose: () => void;
}

const CATEGORY_STYLE: Record<
  string,
  { headerBg: string; headerText: string; badge: string; icon: React.ComponentType<{ className?: string }> }
> = {
  trigger: { headerBg: 'bg-[#EFF6FF]', headerText: 'text-[#1D4ED8]', badge: '触发器', icon: Zap },
  'platform-ai': { headerBg: 'bg-[#F0FDF4]', headerText: 'text-[#15803D]', badge: 'AI 能力', icon: Cpu },
  'platform-app': { headerBg: 'bg-[#F5F3FF]', headerText: 'text-[#6D28D9]', badge: '子应用', icon: Boxes },
  logic: { headerBg: 'bg-[#FFFBEB]', headerText: 'text-[#B45309]', badge: '逻辑控制', icon: GitBranch },
  data: { headerBg: 'bg-[#F0F9FF]', headerText: 'text-[#0369A1]', badge: '数据转换', icon: Database },
  end: { headerBg: 'bg-[#F3F4F6]', headerText: 'text-[#374151]', badge: '结束输出', icon: Flag },
};

function WorkflowStudioNode({ data, selected }: NodeProps) {
  const d = (data || {}) as Record<string, any>;
  const category = String(d.category || 'platform-ai');
  const style = CATEGORY_STYLE[category] || CATEGORY_STYLE['platform-ai'];
  const Icon = style.icon;
  const runState = d._runState as 'idle' | 'running' | 'success' | 'failed' | 'skipped' | undefined;

  const isTrigger = category === 'trigger';
  const isEnd = category === 'end';
  const isCondition = category === 'logic' && d.nodeType === '条件分支';

  const borderClass =
    runState === 'running'
      ? 'border-[#2563EB] ring-2 ring-[#2563EB]/30'
      : runState === 'success'
        ? 'border-[#10B981] ring-2 ring-[#10B981]/20'
        : runState === 'failed'
          ? 'border-[#EF4444] ring-2 ring-[#EF4444]/20'
          : runState === 'skipped'
            ? 'border-dashed border-[#CBD5E1] opacity-70'
            : selected
              ? 'border-[#2563EB] ring-2 ring-[#2563EB]/15'
              : 'border-[#D1D5DB] hover:border-[#9CA3AF]';

  return (
    <div className={`w-[244px] bg-white rounded-lg border shadow-sm transition-all relative ${borderClass}`}>
      {/* 仅非触发器节点具备输入端口 */}
      {!isTrigger && (
        <Handle
          type="target"
          position={Position.Left}
          className="!w-2.5 !h-2.5 !bg-white !border-2 !border-[#2563EB]"
        />
      )}

      <div className={`flex items-center justify-between px-3 py-2 rounded-t-lg border-b border-[#E5E7EB] ${style.headerBg}`}>
        <div className={`flex items-center gap-1.5 text-xs font-semibold ${style.headerText}`}>
          <Icon className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate max-w-[140px]">{d.label || d.nodeType || '未命名节点'}</span>
        </div>
        <span className="text-[10px] font-medium text-[#6B7280] shrink-0">{style.badge}</span>
      </div>

      <div className={`px-3 py-2.5 text-[11px] text-[#4B5563] space-y-1 ${isCondition ? 'pr-14' : ''}`}>
        {category === 'platform-ai' && (
          <>
            <div className="font-mono text-[#111827] truncate">{d.capabilityId || '未绑定 AI 能力'}</div>
            <div className="text-[#6B7280] truncate">
              {d.capabilityType === 'text' && `Temp ${d.temperature ?? 0.7} · Max ${d.maxTokens ?? 1024}`}
              {d.capabilityType === 'img' && `尺寸 ${d.imageSize || '1024x1024'} · 最多 ${d.maxImages ?? 1} 张`}
              {d.capabilityType === 'audio' && `音色 ${d.voice || 'nova'} · 语速 ${d.speed ?? 1.0}x`}
              {d.capabilityType === 'video' && `${d.resolution || '1080p'} · ${d.duration ?? 5}s · ${d.aspectRatio || '16:9'}`}
            </div>
          </>
        )}
        {category === 'platform-app' && (
          <div className="font-mono text-[#111827] truncate">子应用：{d.appId || '未选择'}</div>
        )}
        {category === 'trigger' && (
          <div className="text-[#6B7280] truncate">
            {d.nodeType === '定时触发' ? `Cron: ${d.cron || '未配置'}` : d.inputSchema || '入口变量: user_input'}
          </div>
        )}
        {category === 'logic' && (
          <div className="font-mono text-[#111827] truncate" title={d.expression || ''}>
            {isCondition ? d.expression || '请配置判断表达式' : '等待上游并行分支汇聚'}
          </div>
        )}
        {category === 'data' && <div className="text-[#6B7280] truncate">{d.transformMode || 'JSON 字段提取/映射'}</div>}
        {category === 'end' && <div className="text-[#6B7280] truncate">输出最终结构化 JSON</div>}

        {runState && runState !== 'idle' && (
          <div className="pt-1 border-t border-[#F3F4F6] flex items-center justify-between text-[10px]">
            <span
              className={
                runState === 'running'
                  ? 'text-[#2563EB] font-medium'
                  : runState === 'success'
                    ? 'text-[#059669] font-medium'
                    : runState === 'skipped'
                      ? 'text-[#64748B] font-medium'
                      : 'text-[#DC2626] font-medium'
              }
            >
              {runState === 'running'
                ? '正在执行...'
                : runState === 'success'
                  ? '执行成功'
                  : runState === 'skipped'
                    ? '未命中分支（已跳过）'
                    : '执行失败'}
            </span>
          </div>
        )}
      </div>

      {/* 输出端口：条件分支有 True/False 两个命名出口，End 无出口 */}
      {!isEnd && !isCondition && (
        <Handle
          type="source"
          position={Position.Right}
          className="!w-2.5 !h-2.5 !bg-[#2563EB] !border-2 !border-white"
        />
      )}

      {isCondition && (
        <>
          <span
            className="absolute right-3 text-[10px] font-medium text-[#059669] pointer-events-none select-none"
            style={{ top: 'calc(44% - 7px)' }}
          >
            满足
          </span>
          <Handle
            id="true"
            type="source"
            position={Position.Right}
            style={{ top: '44%' }}
            className="!w-2.5 !h-2.5 !bg-[#059669] !border-2 !border-white"
          />
          <span
            className="absolute right-3 text-[10px] font-medium text-[#D97706] pointer-events-none select-none"
            style={{ top: 'calc(76% - 7px)' }}
          >
            否则
          </span>
          <Handle
            id="false"
            type="source"
            position={Position.Right}
            style={{ top: '76%' }}
            className="!w-2.5 !h-2.5 !bg-[#D97706] !border-2 !border-white"
          />
        </>
      )}
    </div>
  );
}

const NODE_TYPES = { workflowNode: WorkflowStudioNode };

function WorkflowStudioInner({ workflow, onClose }: WorkflowStudioViewProps) {
  const { db, upsertWorkflowApp, setAppAuthorizedBizLines, appendTask } = usePlatform();

  const syncedInitialBizIds = useMemo(
    () => db.businessLines.filter((b) => b.appIds.includes(workflow.id)).map((b) => b.id),
    [db.businessLines, workflow.id]
  );

  const [activeSubTab, setActiveSubTab] = useState<'canvas' | 'settings' | 'auth' | 'history'>('canvas');
  const [meta, setMeta] = useState({
    name: workflow.name,
    desc: workflow.desc,
    status: workflow.status,
    errorHandling: workflow.errorHandling,
    maxRetries: workflow.maxRetries,
    timeoutSec: workflow.timeoutSec,
    authorizedBizLines: syncedInitialBizIds.length > 0 ? syncedInitialBizIds : workflow.authorizedBizLines,
  });

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(
    workflow.nodes.map((n) => ({
      id: n.id,
      type: 'workflowNode',
      position: n.position,
      data: { ...n.data },
    }))
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(
    workflow.edges.map((e) => ({
      ...e,
      type: 'smoothstep',
      markerEnd: { type: MarkerType.ArrowClosed, color: '#64748B' },
      style: { stroke: '#64748B', strokeWidth: 1.75 },
    }))
  );

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(workflow.nodes[0]?.id || null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [executions, setExecutions] = useState<WorkflowExecutionRecord[]>(workflow.executions || []);
  const [selectedExec, setSelectedExec] = useState<WorkflowExecutionRecord | null>(null);

  const [runModalOpen, setRunModalOpen] = useState(false);
  const [dryRunInput, setDryRunInput] = useState('夏季新款防晒衣户外海边营销素材生成');
  const [isRunning, setIsRunning] = useState(false);
  const [showDiagPanel, setShowDiagPanel] = useState(false);

  // 实时 DAG 全图静态诊断
  const diagnostics = useMemo(
    () => validateWorkflowGraph(nodes, edges, db.capabilities, db.simpleApps),
    [nodes, edges, db.capabilities, db.simpleApps]
  );
  const errorDiags = diagnostics.filter((d) => d.severity === 'error');
  const warnDiags = diagnostics.filter((d) => d.severity === 'warning');

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );

  const selectedEdge = useMemo(
    () => edges.find((e) => e.id === selectedEdgeId) || null,
    [edges, selectedEdgeId]
  );

  const hasRunHighlight = useMemo(
    () => nodes.some((n) => {
      const s = (n.data as any)?._runState;
      return Boolean(s && s !== 'idle');
    }),
    [nodes]
  );

  const resetRunHighlights = () => {
    setNodes((nds) => nds.map((n) => ({ ...n, data: { ...n.data, _runState: 'idle' } })));
    toast.success('已重置画布运行高亮状态');
  };

  const deleteSelectedEdge = () => {
    if (!selectedEdgeId) return;
    setEdges((eds) => eds.filter((e) => e.id !== selectedEdgeId));
    setSelectedEdgeId(null);
    toast.success('已删除所选连线');
  };

  const upstreamGroups = useMemo(
    () => (selectedNodeId ? getUpstreamVariableGroups(selectedNodeId, nodes, edges) : []),
    [selectedNodeId, nodes, edges]
  );

  // 严格 DAG 环路与边界约束拦截（实时阻断 A→B→C→A）
  const handleConnect = useCallback(
    (connection: Connection) => {
      const check = validateConnection(connection, nodes, edges);
      if (!check.valid) {
        toast.error('连线已拦截', {
          description: check.reason,
          duration: 4500,
        });
        return;
      }

      const label =
        connection.sourceHandle === 'true'
          ? '满足 (True)'
          : connection.sourceHandle === 'false'
            ? '否则 (False)'
            : undefined;

      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            type: 'smoothstep',
            label,
            labelStyle: { fontSize: 11, fill: '#4B5563', fontWeight: 500 },
            labelBgStyle: { fill: '#FFFFFF', fillOpacity: 0.9 },
            markerEnd: { type: MarkerType.ArrowClosed, color: '#64748B' },
            style: { stroke: '#64748B', strokeWidth: 1.75 },
          },
          eds
        )
      );
      toast.success('节点连线成功');
    },
    [nodes, edges, setEdges]
  );

  const addNodeToCanvas = (preset: {
    label: string;
    nodeType: string;
    category: string;
    extraData?: Record<string, any>;
  }) => {
    const id = `node_${preset.category.replace('-', '_')}_${Date.now().toString().slice(-4)}`;
    const offset = (nodes.length % 5) * 40;
    const newNode: Node = {
      id,
      type: 'workflowNode',
      position: { x: 240 + offset * 2, y: 120 + offset },
      data: {
        label: preset.label,
        nodeType: preset.nodeType,
        category: preset.category,
        ...preset.extraData,
      },
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
    toast.success(`已添加节点「${preset.label}」`);
  };

  const updateSelectedNodeData = (patch: Record<string, any>) => {
    if (!selectedNodeId) return;
    setNodes((nds) =>
      nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, ...patch } } : n))
    );
  };

  const deleteSelectedNode = () => {
    if (!selectedNodeId) return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId));
    setSelectedNodeId(null);
    toast.success('已移除所选节点及其关联连线');
  };

  const buildWorkflowPayload = (nextStatus?: 'published' | 'unpublished', nextExecs?: WorkflowExecutionRecord[], addRuns = 0): WorkflowApp => ({
    ...workflow,
    name: meta.name.trim() || workflow.name,
    desc: meta.desc.trim(),
    status: nextStatus ?? meta.status,
    errorHandling: meta.errorHandling,
    maxRetries: meta.maxRetries,
    timeoutSec: meta.timeoutSec,
    authorizedBizLines: meta.authorizedBizLines,
    runs: workflow.runs + addRuns,
    nodes: nodes.map((n) => {
      const cleanData = { ...(n.data as Record<string, any>) };
      delete cleanData._runState;
      return {
        id: n.id,
        type: 'workflowNode',
        position: n.position,
        data: cleanData,
      };
    }),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      label: typeof e.label === 'string' ? e.label : undefined,
      animated: Boolean(e.animated),
    })),
    executions: nextExecs ?? executions,
  });

  const handleSave = (publishAction?: 'published' | 'unpublished') => {
    if (publishAction === 'published' && errorDiags.length > 0) {
      setShowDiagPanel(true);
      toast.error(`发布受阻：发现 ${errorDiags.length} 项拓扑/配置错误`, {
        description: errorDiags[0].message,
      });
      return;
    }
    const payload = buildWorkflowPayload(publishAction);
    upsertWorkflowApp(payload);
    setAppAuthorizedBizLines(payload.id, 'workflow', payload.authorizedBizLines);
    if (publishAction) {
      setMeta((m) => ({ ...m, status: publishAction }));
    }
    toast.success(
      publishAction === 'published'
        ? '工作流校验通过并已上架（业务线授权已同步）'
        : publishAction === 'unpublished'
          ? '工作流已保存并下架'
          : '工作流草稿已保存（业务线授权已同步）'
    );
  };

  // 真实拓扑排序逐步试运行（支持条件分支路由 + 上游模板插值 + 写入任务管理）
  const handleExecuteDryRun = async () => {
    if (errorDiags.length > 0) {
      setShowDiagPanel(true);
      toast.error(`无法试运行：存在 ${errorDiags.length} 项错误`, { description: errorDiags[0].message });
      return;
    }

    const { order, hasCycle } = topologicalSort(nodes, edges);
    if (hasCycle) {
      toast.error('存在循环依赖，无法执行工作流');
      return;
    }

    setRunModalOpen(false);
    setIsRunning(true);
    setActiveSubTab('canvas');

    const startTime = formatDateTime();
    const steps: WorkflowExecutionStep[] = [];
    let totalDuration = 0;

    // 真实上下文：保存每个节点实际产出与条件分支结果
    const contextMap: Record<string, Record<string, any>> = {};
    const executedNodeIds = new Set<string>();
    const branchDecisions: Record<string, 'true' | 'false'> = {};

    // 重置状态
    setNodes((nds) => nds.map((n) => ({ ...n, data: { ...n.data, _runState: 'idle' } })));

    for (const node of order) {
      const d = (node.data || {}) as Record<string, any>;
      const isTrigger = d.category === 'trigger';

      // 判断当前节点是否被至少一条有效上游边激活
      if (!isTrigger) {
        const incoming = edges.filter((e) => e.target === node.id);
        const activated = incoming.some((edge) => {
          if (!executedNodeIds.has(edge.source)) return false;
          const decision = branchDecisions[edge.source];
          if (decision && edge.sourceHandle && edge.sourceHandle !== decision) {
            return false;
          }
          return true;
        });

        if (!activated) {
          setNodes((nds) =>
            nds.map((n) => (n.id === node.id ? { ...n, data: { ...n.data, _runState: 'skipped' } } : n))
          );
          steps.push({
            nodeId: node.id,
            nodeName: String(d.label || node.id),
            nodeType: String(d.nodeType || d.category),
            status: 'skipped',
            durationMs: 0,
            input: { skipped: true },
            output: { skipped: true, reason: '未命中上游条件分支，已自动跳过' },
          });
          continue;
        }
      }

      setNodes((nds) =>
        nds.map((n) => (n.id === node.id ? { ...n, data: { ...n.data, _runState: 'running' } } : n))
      );

      const stepMs = d.category === 'platform-ai' ? 420 + Math.floor(Math.random() * 420) : 180;
      await new Promise((r) => setTimeout(r, stepMs));
      totalDuration += stepMs;

      const renderedPrompt =
        typeof d.promptTemplate === 'string'
          ? renderWorkflowTemplate(d.promptTemplate, dryRunInput, contextMap)
          : undefined;
      const renderedMapping =
        typeof d.outputMapping === 'string'
          ? renderWorkflowTemplate(d.outputMapping, dryRunInput, contextMap)
          : undefined;

      let output: Record<string, any> = {};
      if (isTrigger) {
        output = { user_input: dryRunInput, biz_id: '平台调试', timestamp: startTime };
      } else if (d.category === 'platform-ai') {
        const capType = d.capabilityType || 'text';
        const briefInput = (renderedPrompt || dryRunInput).slice(0, 48);
        if (capType === 'img') {
          output = {
            image_urls: [`https://cdn.aibase.example/debug/${node.id}_1.png`],
            revised_prompt: `Commercial visual for: ${briefInput}`,
          };
        } else if (capType === 'audio') {
          output = { audio_url: `https://cdn.aibase.example/debug/${node.id}.mp3`, duration_sec: 12.4 };
        } else if (capType === 'video') {
          output = { video_url: `https://cdn.aibase.example/debug/${node.id}.mp4`, resolution: d.resolution || '1080p' };
        } else {
          output = {
            text: `【${d.label} 输出】已基于能力 ${d.capabilityId} 完成推理（实际入参：${briefInput}）`,
            usage_tokens: 320 + Math.floor(Math.random() * 240),
          };
        }
      } else if (d.category === 'platform-app') {
        output = {
          output: `子应用 ${d.appId} 已处理「${(renderedPrompt || dryRunInput).slice(0, 36)}」并返回有效结果`,
          task_id: `SUB-${Date.now().toString().slice(-6)}`,
        };
      } else if (d.category === 'logic' && d.nodeType === '条件分支') {
        const evalRes = evaluateConditionExpression(String(d.expression || ''), dryRunInput, contextMap);
        const branch: 'true' | 'false' = evalRes.matched ? 'true' : 'false';
        branchDecisions[node.id] = branch;
        output = {
          branch,
          matched: evalRes.matched,
          rule: evalRes.rule,
          evaluatedValue: evalRes.resolvedValue,
          expression: d.expression || '',
        };
      } else if (d.category === 'logic') {
        output = { mergedInputs: Object.keys(contextMap).length, status: 'merged' };
      } else if (d.category === 'data') {
        let parsed: any = renderedMapping || { transformed: true, sourceInput: dryRunInput };
        if (renderedMapping) {
          try {
            parsed = JSON.parse(renderedMapping);
          } catch {
            parsed = { raw: renderedMapping };
          }
        }
        output = { result: parsed };
      } else {
        let finalPayload: any = { status: 'completed', finishedAt: formatDateTime() };
        if (renderedMapping) {
          try {
            finalPayload = JSON.parse(renderedMapping);
          } catch {
            finalPayload = { rawOutput: renderedMapping };
          }
        }
        output = finalPayload;
      }

      contextMap[node.id] = output;
      executedNodeIds.add(node.id);

      steps.push({
        nodeId: node.id,
        nodeName: String(d.label || node.id),
        nodeType: String(d.nodeType || d.category),
        status: 'success',
        durationMs: stepMs,
        input: {
          capabilityId: d.capabilityId,
          renderedPrompt: renderedPrompt ? renderedPrompt.slice(0, 160) : undefined,
          expression: d.expression,
        },
        output,
      });

      setNodes((nds) =>
        nds.map((n) => (n.id === node.id ? { ...n, data: { ...n.data, _runState: 'success' } } : n))
      );
    }

    const endTime = formatDateTime();
    const record: WorkflowExecutionRecord = {
      id: `exec_${Date.now().toString().slice(-6)}`,
      startTime,
      endTime,
      status: 'success',
      triggerType: '平台画布试运行',
      durationMs: totalDuration,
      steps,
    };

    const nextExecs = [record, ...executions];
    setExecutions(nextExecs);
    upsertWorkflowApp(buildWorkflowPayload(undefined, nextExecs, 1));

    const executedCount = steps.filter((s) => s.status === 'success').length;
    const skippedCount = steps.filter((s) => s.status === 'skipped').length;

    // 同步落库至任务管理（强制归类「平台调试」）
    appendTask({
      id: `TSK-${Date.now().toString().slice(-8)}`,
      createTime: endTime,
      appType: 'workflow',
      appId: workflow.id,
      appName: meta.name,
      businessLine: '平台调试',
      status: 'completed',
      errorCode: null,
      durationMs: totalDuration,
      inputSummary: dryRunInput.slice(0, 80),
      outputSummary: `DAG 执行完成：命中执行 ${executedCount} 个节点${skippedCount > 0 ? `，条件跳过 ${skippedCount} 个节点` : ''}（记录 ${record.id}）`,
    });

    setIsRunning(false);
    toast.success(`试运行完成（执行 ${executedCount} 个，跳过 ${skippedCount} 个，耗时 ${totalDuration}ms）`, {
      description: '执行轨迹已写入「执行历史」并同步记录至「任务管理 · 平台调试」',
    });
  };

  const insertVariableToken = (field: 'promptTemplate' | 'expression' | 'outputMapping', token: string) => {
    if (!selectedNode) return;
    const current = String((selectedNode.data as any)?.[field] || '');
    updateSelectedNodeData({ [field]: current ? `${current} ${token}` : token });
  };

  const renderNodeConfigPanel = () => {
    if (selectedEdge) {
      const srcNode = nodes.find((n) => n.id === selectedEdge.source);
      const tgtNode = nodes.find((n) => n.id === selectedEdge.target);
      const branchLabel =
        selectedEdge.sourceHandle === 'true'
          ? '条件分支 · 满足 (True)'
          : selectedEdge.sourceHandle === 'false'
            ? '条件分支 · 否则 (False)'
            : '普通顺序连线';
      return (
        <div className="h-full flex flex-col">
          <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-[#111827]">连线关系属性</div>
              <div className="text-[11px] font-mono text-[#6B7280]">{selectedEdge.id}</div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedEdgeId(null)}
              className="p-1 text-[#6B7280] hover:text-[#111827] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="p-4 space-y-4 text-xs">
            <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-3 space-y-2">
              <div>
                <div className="text-[11px] text-[#6B7280]">上游起点节点</div>
                <div className="font-medium text-[#111827] mt-0.5">
                  {(srcNode?.data as any)?.label || selectedEdge.source}
                </div>
              </div>
              <div className="text-[#9CA3AF] text-[11px]">↓ {branchLabel}</div>
              <div>
                <div className="text-[11px] text-[#6B7280]">下游目标节点</div>
                <div className="font-medium text-[#111827] mt-0.5">
                  {(tgtNode?.data as any)?.label || selectedEdge.target}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={deleteSelectedEdge}
              className="w-full py-2 text-xs font-medium text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              删除此连线
            </button>
          </div>
        </div>
      );
    }

    if (!selectedNode) {
      return (
        <div className="h-full flex flex-col items-center justify-center text-center px-6 text-xs text-[#6B7280]">
          <WorkflowIcon className="w-8 h-8 text-[#D1D5DB] mb-2" />
          <p className="font-medium text-[#374151]">未选中节点或连线</p>
          <p className="mt-1">点击画布中任意节点可配置参数并引用上游变量，点击任意连线可查看或删除。</p>
        </div>
      );
    }

    const d = (selectedNode.data || {}) as Record<string, any>;
    const cat = String(d.category || '');
    const selectedCap = db.capabilities.find((c) => c.id === d.capabilityId);
    const capCategory: CapabilityCategory = (selectedCap?.category || d.capabilityType || 'text') as CapabilityCategory;
    const capEnabledParams = new Set(selectedCap?.enabledParams || []);

    return (
      <div className="h-full flex flex-col">
        <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-[#111827]">节点参数配置</div>
            <div className="text-[11px] font-mono text-[#6B7280]">{selectedNode.id}</div>
          </div>
          <button
            type="button"
            onClick={deleteSelectedNode}
            title="删除此节点"
            className="p-1.5 text-[#DC2626] hover:bg-[#FEF2F2] rounded cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          <div>
            <label className="block text-[#4B5563] font-medium mb-1">节点名称</label>
            <input
              value={d.label || ''}
              onChange={(e) => updateSelectedNodeData({ label: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          {/* 触发器专属参数 */}
          {cat === 'trigger' && (
            <div className="space-y-3">
              <div>
                <label className="block text-[#4B5563] font-medium mb-1">触发类型</label>
                <GlassSelect
                  value={d.nodeType || '手动触发'}
                  onChange={(e) => updateSelectedNodeData({ nodeType: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded bg-white focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="手动触发">手动 / API 触发</option>
                  <option value="Webhook 触发">Webhook 触发</option>
                  <option value="定时触发">定时 Cron 触发</option>
                </GlassSelect>
              </div>
              {d.nodeType === '定时触发' ? (
                <div>
                  <label className="block text-[#4B5563] font-medium mb-1">Cron 表达式（5 段标准格式）</label>
                  <input
                    value={d.cron || ''}
                    onChange={(e) => updateSelectedNodeData({ cron: e.target.value })}
                    placeholder="如 0 9 * * 1-5"
                    className="w-full px-2.5 py-1.5 font-mono border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[#4B5563] font-medium mb-1">入参定义说明</label>
                  <input
                    value={d.inputSchema || 'user_input (string)'}
                    onChange={(e) => updateSelectedNodeData({ inputSchema: e.target.value })}
                    className="w-full px-2.5 py-1.5 font-mono border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              )}
            </div>
          )}

          {/* 平台 AI 能力节点 */}
          {cat === 'platform-ai' && (
            <div className="space-y-3">
              <div>
                <label className="block text-[#4B5563] font-medium mb-1">复用简单应用（可选）</label>
                <GlassSelect
                  value={d.sourceSimpleAppId || ''}
                  onChange={(e) => {
                    const appId = e.target.value;
                    if (!appId) {
                      updateSelectedNodeData({ sourceSimpleAppId: '' });
                      return;
                    }
                    const simpleApp = db.simpleApps.find((a) => a.id === appId);
                    if (!simpleApp?.config) return;
                    const cap = db.capabilities.find((c) => c.id === simpleApp.config?.capabilityId);
                    updateSelectedNodeData({
                      sourceSimpleAppId: appId,
                      label: simpleApp.name,
                      capabilityId: simpleApp.config.capabilityId,
                      capabilityType: cap?.category || 'text',
                      presetId: simpleApp.config.promptPresetId || '',
                      promptTemplate: simpleApp.config.promptTemplate || '{{user_input}}',
                      temperature: simpleApp.config.temperature ?? d.temperature ?? 0.7,
                      maxTokens: simpleApp.config.maxTokens ?? d.maxTokens ?? 1024,
                      imageSize: simpleApp.config.imageSize || d.imageSize || '1024x1024',
                      voice: simpleApp.config.voice || d.voice || 'nova',
                    });
                  }}
                  className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded bg-white focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="">自定义能力配置</option>
                  {db.simpleApps
                    .filter((a) => Boolean(a.config?.capabilityId))
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </GlassSelect>
              </div>

              <div>
                <label className="block text-[#4B5563] font-medium mb-1">AI 能力</label>
                <GlassSelect
                  value={d.capabilityId || ''}
                  onChange={(e) => {
                    const nextCap = db.capabilities.find((c) => c.id === e.target.value);
                    updateSelectedNodeData({
                      sourceSimpleAppId: '',
                      capabilityId: e.target.value,
                      capabilityType: nextCap?.category || 'text',
                    });
                  }}
                  className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded bg-white focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="">请选择 AI 能力</option>
                  {db.capabilities.map((cap) => (
                    <option key={cap.id} value={cap.id}>
                      {cap.id} · {cap.name}
                    </option>
                  ))}
                </GlassSelect>
              </div>

              {capCategory !== 'audio' && (
                <div>
                  <label className="block text-[#4B5563] font-medium mb-1">绑定预设提示词（可选）</label>
                  <GlassSelect
                    value={d.presetId || ''}
                    onChange={(e) => updateSelectedNodeData({ presetId: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded bg-white focus:outline-none focus:border-[#2563EB]"
                  >
                    <option value="">不使用预设</option>
                    {db.presets
                      .filter((p) => p.category === 'general' || p.category === capCategory)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </GlassSelect>
                </div>
              )}

              <div>
                <label className="block text-[#4B5563] font-medium mb-1">
                  {capCategory === 'audio' ? '待合成文本模板' : '提示词模板 (Prompt Template)'}
                </label>
                <textarea
                  rows={4}
                  value={d.promptTemplate || ''}
                  onChange={(e) => updateSelectedNodeData({ promptTemplate: e.target.value })}
                  placeholder="支持点击下方合法上游变量插入，如 {{user_input}}"
                  className="w-full px-2.5 py-1.5 font-mono text-[11px] border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              {/* 模态专属推理参数（严格遵循 AI 能力中心参数树开放范围） */}
              <div className="pt-1 border-t border-[#F3F4F6] space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
                  <span>已开放推理参数</span>
                  <span className="font-mono">{selectedCap ? `${selectedCap.enabledParams.length} 项` : '未绑定能力'}</span>
                </div>

                {capCategory === 'text' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    {capEnabledParams.has('temperature') && (
                      <div>
                        <label className="block text-[#4B5563] mb-1">温度 (0~2)</label>
                        <input
                          type="number"
                          step={0.1}
                          min={0}
                          max={2}
                          value={d.temperature ?? 0.7}
                          onChange={(e) => updateSelectedNodeData({ temperature: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded tabular-nums"
                        />
                      </div>
                    )}
                    {capEnabledParams.has('max_tokens') && (
                      <div>
                        <label className="block text-[#4B5563] mb-1">最大 Tokens</label>
                        <input
                          type="number"
                          step={128}
                          min={64}
                          max={16384}
                          value={d.maxTokens ?? 1024}
                          onChange={(e) => updateSelectedNodeData({ maxTokens: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                )}

                {capCategory === 'img' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      {capEnabledParams.has('size') && (
                        <div>
                          <label className="block text-[#4B5563] mb-1">输出分辨率</label>
                          <GlassSelect
                            value={d.imageSize || '1024x1024'}
                            onChange={(e) => updateSelectedNodeData({ imageSize: e.target.value })}
                            className="w-full px-2 py-1.5 border border-[#D1D5DB] rounded bg-white"
                          >
                            <option value="1024x1024">1024×1024</option>
                            <option value="1024x1792">1024×1792</option>
                            <option value="1792x1024">1792×1024</option>
                            <option value="2048x2048">2048×2048</option>
                          </GlassSelect>
                        </div>
                      )}
                      {(capEnabledParams.has('sequential_image_generation_options.max_images') ||
                        capEnabledParams.has('sequential_image_generation')) && (
                        <div>
                          <label className="block text-[#4B5563] mb-1">最大出图数 (1~8)</label>
                          <input
                            type="number"
                            min={1}
                            max={8}
                            value={d.maxImages ?? 1}
                            onChange={(e) => updateSelectedNodeData({ maxImages: Number(e.target.value) })}
                            className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded tabular-nums"
                          />
                        </div>
                      )}
                    </div>
                    {capEnabledParams.has('watermark') && (
                      <label className="flex items-center gap-2 text-[#374151] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(d.watermark)}
                          onChange={(e) => updateSelectedNodeData({ watermark: e.target.checked })}
                          className="rounded border-[#D1D5DB]"
                        />
                        <span>开启平台成品水印标记</span>
                      </label>
                    )}
                  </div>
                )}

                {capCategory === 'audio' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    {capEnabledParams.has('voice') && (
                      <div>
                        <label className="block text-[#4B5563] mb-1">发音人音色</label>
                        <GlassSelect
                          value={d.voice || 'nova'}
                          onChange={(e) => updateSelectedNodeData({ voice: e.target.value })}
                          className="w-full px-2 py-1.5 border border-[#D1D5DB] rounded bg-white"
                        >
                          {['alloy', 'echo', 'nova', 'shimmer', 'onyx'].map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </GlassSelect>
                      </div>
                    )}
                    {capEnabledParams.has('speed') && (
                      <div>
                        <label className="block text-[#4B5563] mb-1">语速 (0.25~4.0)</label>
                        <input
                          type="number"
                          step={0.05}
                          min={0.25}
                          max={4}
                          value={d.speed ?? 1.0}
                          onChange={(e) => updateSelectedNodeData({ speed: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded tabular-nums"
                        />
                      </div>
                    )}
                    {capEnabledParams.has('response_format') && (
                      <div className="col-span-2">
                        <label className="block text-[#4B5563] mb-1">编码格式</label>
                        <GlassSelect
                          value={d.responseFormat || 'mp3'}
                          onChange={(e) => updateSelectedNodeData({ responseFormat: e.target.value })}
                          className="w-full px-2 py-1.5 border border-[#D1D5DB] rounded bg-white"
                        >
                          <option value="mp3">mp3</option>
                          <option value="wav">wav</option>
                          <option value="opus">opus</option>
                          <option value="flac">flac</option>
                        </GlassSelect>
                      </div>
                    )}
                  </div>
                )}

                {capCategory === 'video' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    {capEnabledParams.has('resolution') && (
                      <div>
                        <label className="block text-[#4B5563] mb-1">清晰度</label>
                        <GlassSelect
                          value={d.resolution || '1080p'}
                          onChange={(e) => updateSelectedNodeData({ resolution: e.target.value })}
                          className="w-full px-2 py-1.5 border border-[#D1D5DB] rounded bg-white"
                        >
                          <option value="720p">720p</option>
                          <option value="1080p">1080p</option>
                          <option value="4k">4k</option>
                        </GlassSelect>
                      </div>
                    )}
                    {capEnabledParams.has('duration') && (
                      <div>
                        <label className="block text-[#4B5563] mb-1">时长 (秒)</label>
                        <GlassSelect
                          value={String(d.duration ?? 5)}
                          onChange={(e) => updateSelectedNodeData({ duration: Number(e.target.value) })}
                          className="w-full px-2 py-1.5 border border-[#D1D5DB] rounded bg-white"
                        >
                          <option value="5">5 秒</option>
                          <option value="10">10 秒</option>
                          <option value="15">15 秒</option>
                        </GlassSelect>
                      </div>
                    )}
                    {capEnabledParams.has('aspect_ratio') && (
                      <div className="col-span-2">
                        <label className="block text-[#4B5563] mb-1">画幅比例</label>
                        <GlassSelect
                          value={d.aspectRatio || '16:9'}
                          onChange={(e) => updateSelectedNodeData({ aspectRatio: e.target.value })}
                          className="w-full px-2 py-1.5 border border-[#D1D5DB] rounded bg-white"
                        >
                          <option value="16:9">16:9 横屏</option>
                          <option value="9:16">9:16 竖屏</option>
                          <option value="1:1">1:1 方形</option>
                          <option value="21:9">21:9 电影宽银幕</option>
                        </GlassSelect>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 平台子应用节点 */}
          {cat === 'platform-app' && (
            <div className="space-y-3">
              <div>
                <label className="block text-[#4B5563] font-medium mb-1">关联简单应用</label>
                <GlassSelect
                  value={d.appId || ''}
                  onChange={(e) => updateSelectedNodeData({ appId: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded bg-white"
                >
                  <option value="">请选择子应用</option>
                  {db.simpleApps.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.capability})
                    </option>
                  ))}
                </GlassSelect>
              </div>
              <div>
                <label className="block text-[#4B5563] font-medium mb-1">输入参数映射</label>
                <textarea
                  rows={3}
                  value={d.promptTemplate || '{{user_input}}'}
                  onChange={(e) => updateSelectedNodeData({ promptTemplate: e.target.value })}
                  className="w-full px-2.5 py-1.5 font-mono text-[11px] border border-[#D1D5DB] rounded"
                />
              </div>
            </div>
          )}

          {/* 逻辑控制节点 */}
          {cat === 'logic' && d.nodeType === '条件分支' && (
            <div>
              <label className="block text-[#4B5563] font-medium mb-1">条件判断表达式</label>
              <input
                value={d.expression || ''}
                onChange={(e) => updateSelectedNodeData({ expression: e.target.value })}
                placeholder="如 {{node_llm_1.text}}.length > 20"
                className="w-full px-2.5 py-1.5 font-mono text-[11px] border border-[#D1D5DB] rounded"
              />
              <p className="text-[11px] text-[#6B7280] mt-1">
                上方绿色出口对应「满足 (True)」，下方琥珀色出口对应「否则 (False)」。
              </p>
            </div>
          )}

          {/* 数据转换节点 */}
          {cat === 'data' && (
            <div>
              <label className="block text-[#4B5563] font-medium mb-1">JSON 字段提取/模板映射</label>
              <textarea
                rows={4}
                value={d.outputMapping || '{\n  "content": "{{user_input}}"\n}'}
                onChange={(e) => updateSelectedNodeData({ outputMapping: e.target.value })}
                className="w-full px-2.5 py-1.5 font-mono text-[11px] border border-[#D1D5DB] rounded"
              />
            </div>
          )}

          {/* 结束输出节点 */}
          {cat === 'end' && (
            <div>
              <label className="block text-[#4B5563] font-medium mb-1">工作流最终响应 JSON 映射</label>
              <textarea
                rows={5}
                value={d.outputMapping || ''}
                onChange={(e) => updateSelectedNodeData({ outputMapping: e.target.value })}
                placeholder={'{\n  "result": "{{node_llm_1.text}}"\n}'}
                className="w-full px-2.5 py-1.5 font-mono text-[11px] border border-[#D1D5DB] rounded"
              />
            </div>
          )}

          {/* 上游变量可视化插入器（仅允许引用可达上游，从源头杜绝非法引用） */}
          {cat !== 'trigger' && (
            <div className="pt-3 border-t border-[#E5E7EB]">
              <div className="text-[11px] font-semibold text-[#374151] mb-2">可用上游变量（点击插入）</div>
              {upstreamGroups.length === 0 ? (
                <div className="text-[11px] text-[#9CA3AF] bg-[#F9FAFB] border border-dashed border-[#D1D5DB] rounded p-2.5">
                  请先将上游节点连线至本节点，系统将自动解析可引用的合法输出字段。
                </div>
              ) : (
                <div className="space-y-2">
                  {upstreamGroups.map((g) => (
                    <div key={g.nodeId} className="bg-[#F9FAFB] border border-[#E5E7EB] rounded p-2">
                      <div className="text-[11px] font-medium text-[#374151] mb-1.5">{g.nodeLabel}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {g.variables.map((v) => (
                          <button
                            key={v.token}
                            type="button"
                            onClick={() => {
                              const targetField =
                                cat === 'end' || cat === 'data'
                                  ? 'outputMapping'
                                  : cat === 'logic'
                                    ? 'expression'
                                    : 'promptTemplate';
                              insertVariableToken(targetField, v.token);
                            }}
                            className="px-2 py-0.5 text-[11px] font-mono bg-white border border-[#D1D5DB] hover:border-[#2563EB] hover:text-[#2563EB] rounded cursor-pointer"
                            title={v.label}
                          >
                            {v.token}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-[calc(100vh-128px)] min-h-[600px] bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
      {/* 顶部编排工具栏 */}
      <div className="px-4 py-2.5 border-b border-[#E5E7EB] bg-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#4B5563] border border-[#D1D5DB] rounded hover:bg-[#F9FAFB] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回列表
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#111827] truncate">{meta.name}</h2>
              <span
                className={`px-1.5 py-0.5 text-[11px] rounded ${
                  meta.status === 'published'
                    ? 'bg-[#ECFDF5] text-[#059669]'
                    : 'bg-[#F3F4F6] text-[#6B7280]'
                }`}
              >
                {meta.status === 'published' ? '已上架' : '未上架'}
              </span>
            </div>
          </div>
        </div>

        {/* 子视图切换 */}
        <div className="flex items-center gap-1 bg-[#F3F4F6] p-0.5 rounded-md text-xs">
          {[
            { id: 'canvas', label: '画布编排', icon: WorkflowIcon },
            { id: 'settings', label: '运行配置', icon: Sliders },
            { id: 'auth', label: '业务线授权', icon: Building2 },
            { id: 'history', label: `执行历史 (${executions.length})`, icon: History },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeSubTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSubTab(item.id as any)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-medium cursor-pointer transition-colors ${
                  active ? 'bg-white text-[#111827] shadow-xs' : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* 右侧检查、试运行与保存 */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDiagPanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded border cursor-pointer ${
              errorDiags.length > 0
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                : warnDiags.length > 0
                  ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                  : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
            }`}
          >
            {errorDiags.length > 0 ? (
              <ShieldAlert className="w-3.5 h-3.5" />
            ) : warnDiags.length > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>
              {errorDiags.length > 0
                ? `DAG 异常 (${errorDiags.length})`
                : warnDiags.length > 0
                  ? `DAG 提示 (${warnDiags.length})`
                  : 'DAG 校验通过'}
            </span>
          </button>

          {hasRunHighlight && !isRunning && (
            <button
              type="button"
              onClick={resetRunHighlights}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#4B5563] bg-white border border-[#D1D5DB] rounded hover:bg-[#F9FAFB] cursor-pointer"
              title="清除节点试运行状态高亮"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重置高亮
            </button>
          )}

          <button
            type="button"
            disabled={isRunning}
            onClick={() => setRunModalOpen(true)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white border border-[#D1D5DB] text-[#111827] rounded hover:bg-[#F9FAFB] disabled:opacity-50 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 text-[#2563EB]" />
            {isRunning ? '执行中...' : '试运行'}
          </button>

          <button
            type="button"
            onClick={() => handleSave()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white border border-[#D1D5DB] text-[#374151] rounded hover:bg-[#F9FAFB] cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            保存
          </button>

          <button
            type="button"
            onClick={() => handleSave(meta.status === 'published' ? 'unpublished' : 'published')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#2563EB] text-white rounded hover:bg-[#1D4ED8] cursor-pointer"
          >
            <Rocket className="w-3.5 h-3.5" />
            {meta.status === 'published' ? '保存并下架' : '校验并上架'}
          </button>
        </div>
      </div>

      {/* 静态诊断展开面板 */}
      {showDiagPanel && (
        <div className="px-4 py-2.5 bg-[#F9FAFB] border-b border-[#E5E7EB] text-xs space-y-1.5 max-h-40 overflow-y-auto">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#111827]">工作流发布前静态检查（DAG 无环 + 变量作用域 + 必填参数）</span>
            <button
              type="button"
              onClick={() => setShowDiagPanel(false)}
              className="text-[#6B7280] hover:text-[#111827] cursor-pointer"
            >
              收起
            </button>
          </div>
          {diagnostics.length === 0 ? (
            <div className="text-[#059669]">所有拓扑规则、无环约束及上游变量引用均已通过检查。</div>
          ) : (
            diagnostics.map((d) => (
              <div
                key={d.id}
                onClick={() => {
                  if (d.nodeId) {
                    setSelectedNodeId(d.nodeId);
                    setActiveSubTab('canvas');
                  }
                }}
                className={`flex items-center justify-between px-2.5 py-1.5 rounded border ${
                  d.severity === 'error'
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                    : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                } ${d.nodeId ? 'cursor-pointer hover:opacity-90' : ''}`}
              >
                <span>
                  [{d.severity === 'error' ? '错误' : '提示'}] {d.message}
                </span>
                {d.nodeId && <span className="underline ml-2 shrink-0">定位节点</span>}
              </div>
            ))
          )}
        </div>
      )}

      {/* 主体区域 */}
      {activeSubTab === 'canvas' && (
        <div className="flex-1 flex min-h-0">
          {/* 左侧节点组件库（真实联动 AI能力中心 & 简单应用） */}
          <aside className="w-60 border-r border-[#E5E7EB] bg-[#F9FAFB] overflow-y-auto p-3 space-y-4 shrink-0">
            <div>
              <div className="text-[11px] font-semibold text-[#6B7280] uppercase tracking-wider mb-1.5">触发起点</div>
              <div className="space-y-1.5">
                {[
                  { label: '手动/API 触发', nodeType: '手动触发', icon: Zap },
                  { label: 'Webhook 触发', nodeType: 'Webhook 触发', icon: Webhook },
                  { label: '定时 Cron 触发', nodeType: '定时触发', icon: Clock, extra: { cron: '0 9 * * 1-5' } },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.nodeType}
                      type="button"
                      onClick={() =>
                        addNodeToCanvas({
                          label: item.label,
                          nodeType: item.nodeType,
                          category: 'trigger',
                          extraData: item.extra,
                        })
                      }
                      className="w-full flex items-center justify-between px-2.5 py-2 bg-white border border-[#E5E7EB] hover:border-[#2563EB] rounded text-xs text-[#111827] cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Icon className="w-3.5 h-3.5 text-[#2563EB]" />
                        {item.label}
                      </span>
                      <Plus className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-[#6B7280] uppercase tracking-wider mb-1.5">
                平台 AI 能力 ({db.capabilities.length})
              </div>
              <div className="space-y-1.5">
                {db.capabilities.map((cap) => (
                  <button
                    key={cap.id}
                    type="button"
                    onClick={() =>
                      addNodeToCanvas({
                        label: cap.name,
                        nodeType: '平台 AI 能力',
                        category: 'platform-ai',
                        extraData: {
                          capabilityId: cap.id,
                          capabilityType: cap.category,
                          promptTemplate: '{{user_input}}',
                          temperature: 0.7,
                          maxTokens: 1024,
                          imageSize: '1024x1024',
                          maxImages: 1,
                          voice: 'nova',
                          speed: 1.0,
                          duration: 5,
                          resolution: '1080p',
                          aspectRatio: '16:9',
                        },
                      })
                    }
                    className="w-full flex items-center justify-between px-2.5 py-2 bg-white border border-[#E5E7EB] hover:border-[#10B981] rounded text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-[#111827] truncate">{cap.name}</div>
                      <div className="text-[10px] font-mono text-[#6B7280] truncate">{cap.id}</div>
                    </div>
                    <Plus className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0 ml-1" />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-[#6B7280] uppercase tracking-wider mb-1.5">
                复用简单应用 ({db.simpleApps.length})
              </div>
              <div className="space-y-1.5">
                {db.simpleApps.slice(0, 6).map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() =>
                      addNodeToCanvas({
                        label: app.name,
                        nodeType: '复用简单应用',
                        category: 'platform-app',
                        extraData: { appId: app.id, promptTemplate: '{{user_input}}' },
                      })
                    }
                    className="w-full flex items-center justify-between px-2.5 py-2 bg-white border border-[#E5E7EB] hover:border-[#7C3AED] rounded text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-[#111827] truncate">{app.name}</div>
                      <div className="text-[10px] font-mono text-[#6B7280] truncate">{app.capability}</div>
                    </div>
                    <Plus className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0 ml-1" />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-[#6B7280] uppercase tracking-wider mb-1.5">逻辑与输出</div>
              <div className="space-y-1.5">
                {[
                  { label: '条件分支', nodeType: '条件分支', category: 'logic', icon: GitBranch, extra: { expression: '{{user_input}}.length > 0' } },
                  { label: '并行汇聚', nodeType: '并行汇聚', category: 'logic', icon: GitBranch },
                  { label: '数据转换', nodeType: '数据转换', category: 'data', icon: Database },
                  { label: '结束输出', nodeType: '结束输出', category: 'end', icon: Flag, extra: { outputMapping: '{\n  "status": "ok"\n}' } },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() =>
                        addNodeToCanvas({
                          label: item.label,
                          nodeType: item.nodeType,
                          category: item.category,
                          extraData: item.extra,
                        })
                      }
                      className="w-full flex items-center justify-between px-2.5 py-2 bg-white border border-[#E5E7EB] hover:border-[#D97706] rounded text-xs text-[#111827] cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Icon className="w-3.5 h-3.5 text-[#D97706]" />
                        {item.label}
                      </span>
                      <Plus className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          {/* 中央浅色专业 DAG 画布 */}
          <div className="flex-1 relative bg-[#F8FAFC]">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={handleConnect}
              onNodeClick={(_, node) => {
                setSelectedEdgeId(null);
                setSelectedNodeId(node.id);
              }}
              onEdgeClick={(_, edge) => {
                setSelectedNodeId(null);
                setSelectedEdgeId(edge.id);
              }}
              onPaneClick={() => {
                setSelectedNodeId(null);
                setSelectedEdgeId(null);
              }}
              connectionLineType={ConnectionLineType.SmoothStep}
              fitView
              deleteKeyCode={['Backspace', 'Delete']}
            >
              <Background color="#CBD5E1" gap={18} size={1} />
              <Controls showInteractive={false} />
              <MiniMap
                nodeStrokeColor="#94A3B8"
                nodeColor="#FFFFFF"
                maskColor="rgba(248, 250, 252, 0.72)"
                className="!border !border-[#E5E7EB] !rounded-md"
              />
            </ReactFlow>

            <div className="absolute bottom-3 left-14 bg-white/95 border border-[#E5E7EB] rounded px-2.5 py-1 text-[11px] text-[#4B5563] pointer-events-none">
              DAG 无环约束已开启：严禁成环（A→B→C→A）；点击连线可在右侧面板删除或按 Delete 键删除。
            </div>
          </div>

          {/* 右侧节点配置面板 */}
          <aside className="w-80 border-l border-[#E5E7EB] bg-white shrink-0">{renderNodeConfigPanel()}</aside>
        </div>
      )}

      {/* 运行配置 Tab */}
      {activeSubTab === 'settings' && (
        <div className="flex-1 overflow-y-auto p-6 bg-[#F7F8FA]">
          <div className="max-w-2xl bg-white border border-[#E5E7EB] rounded-lg p-6 space-y-4 text-xs">
            <h3 className="text-sm font-semibold text-[#111827]">工作流基础信息与容错策略</h3>
            <div>
              <label className="block text-[#4B5563] font-medium mb-1">工作流名称</label>
              <input
                value={meta.name}
                onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value }))}
                className="w-full px-3 py-2 border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-[#4B5563] font-medium mb-1">业务场景描述</label>
              <textarea
                rows={3}
                value={meta.desc}
                onChange={(e) => setMeta((m) => ({ ...m, desc: e.target.value }))}
                className="w-full px-3 py-2 border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="block text-[#4B5563] font-medium mb-1">节点异常策略</label>
                <GlassSelect
                  value={meta.errorHandling}
                  onChange={(e) => setMeta((m) => ({ ...m, errorHandling: e.target.value as any }))}
                  className="w-full px-2.5 py-2 border border-[#D1D5DB] rounded bg-white"
                >
                  <option value="stop">立即终止并告警</option>
                  <option value="retry">自动退避重试</option>
                  <option value="continue">跳过失败节点继续</option>
                </GlassSelect>
              </div>
              <div>
                <label className="block text-[#4B5563] font-medium mb-1">最大重试次数</label>
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={meta.maxRetries}
                  onChange={(e) => setMeta((m) => ({ ...m, maxRetries: Number(e.target.value) }))}
                  className="w-full px-2.5 py-2 border border-[#D1D5DB] rounded tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[#4B5563] font-medium mb-1">全局超时 (秒)</label>
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={meta.timeoutSec}
                  onChange={(e) => setMeta((m) => ({ ...m, timeoutSec: Number(e.target.value) }))}
                  className="w-full px-2.5 py-2 border border-[#D1D5DB] rounded tabular-nums"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 业务线授权 Tab */}
      {activeSubTab === 'auth' && (
        <div className="flex-1 overflow-y-auto p-6 bg-[#F7F8FA]">
          <div className="max-w-2xl bg-white border border-[#E5E7EB] rounded-lg p-6 space-y-3">
            <h3 className="text-sm font-semibold text-[#111827]">可调用此工作流的业务线</h3>
            <p className="text-xs text-[#6B7280]">勾选后，对应业务线可通过其 API Token 触发本工作流异步运行接口。</p>
            <div className="divide-y divide-[#F3F4F6] border border-[#E5E7EB] rounded-md">
              {db.businessLines.map((biz) => {
                const checked = meta.authorizedBizLines.includes(biz.id);
                return (
                  <label key={biz.id} className="flex items-center justify-between px-4 py-3 text-xs cursor-pointer hover:bg-[#F9FAFB]">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setMeta((m) => ({
                            ...m,
                            authorizedBizLines: e.target.checked
                              ? [...m.authorizedBizLines, biz.id]
                              : m.authorizedBizLines.filter((id) => id !== biz.id),
                          }));
                        }}
                      />
                      <div>
                        <div className="font-medium text-[#111827]">{biz.name}</div>
                        <div className="text-[#6B7280]">负责人：{biz.manager}</div>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-[#6B7280]">{biz.id}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 执行历史 Tab */}
      {activeSubTab === 'history' && (
        <div className="flex-1 overflow-y-auto p-6 bg-[#F7F8FA]">
          <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#4B5563]">
                  <th className="py-3 px-4">运行 ID</th>
                  <th className="py-3 px-4">触发来源</th>
                  <th className="py-3 px-4">状态</th>
                  <th className="py-3 px-4">执行节点数</th>
                  <th className="py-3 px-4">总耗时</th>
                  <th className="py-3 px-4">开始时间</th>
                  <th className="py-3 px-4 text-left">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {executions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#6B7280]">
                      暂无执行记录，点击右上角「试运行」即可测试工作流
                    </td>
                  </tr>
                ) : (
                  executions.map((ex) => (
                    <tr key={ex.id} className="hover:bg-[#F9FAFB]">
                      <td className="py-3 px-4 font-mono text-[#111827]">{ex.id}</td>
                      <td className="py-3 px-4 text-[#374151]">{ex.triggerType}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded ${
                            ex.status === 'success' ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FEF2F2] text-[#DC2626]'
                          }`}
                        >
                          {ex.status === 'success' ? '执行成功' : '执行失败'}
                        </span>
                      </td>
                      <td className="py-3 px-4 tabular-nums">{ex.steps.length}</td>
                      <td className="py-3 px-4 tabular-nums">{ex.durationMs} ms</td>
                      <td className="py-3 px-4 tabular-nums text-[#6B7280]">{ex.startTime}</td>
                      <td className="py-3 px-4 text-left">
                        <button
                          type="button"
                          onClick={() => setSelectedExec(ex)}
                          className="text-[#2563EB] hover:underline font-medium cursor-pointer"
                        >
                          查看链路追踪
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 试运行输入弹窗 */}
      {runModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-lg w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#111827]">工作流拓扑试运行</span>
              <button type="button" onClick={() => setRunModalOpen(false)} className="text-[#6B7280] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <label className="block text-[#4B5563] font-medium">入口测试输入 (user_input)</label>
              <textarea
                rows={4}
                value={dryRunInput}
                onChange={(e) => setDryRunInput(e.target.value)}
                className="w-full px-3 py-2 border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
              />
              <p className="text-[11px] text-[#6B7280]">
                系统将按 Kahn 拓扑排序顺序依次执行各节点，并自动落库至「任务管理 · 平台调试」。
              </p>
            </div>
            <div className="px-4 py-3 bg-[#F9FAFB] border-t border-[#E5E7EB] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRunModalOpen(false)}
                className="px-3 py-1.5 text-xs border border-[#D1D5DB] rounded bg-white text-[#374151] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleExecuteDryRun}
                className="px-3.5 py-1.5 text-xs font-medium bg-[#2563EB] text-white rounded hover:bg-[#1D4ED8] cursor-pointer"
              >
                开始拓扑运行
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 执行链路追踪详情抽屉 */}
      {selectedExec && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col">
            <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-[#111827]">节点级执行链路追踪</div>
                <div className="text-xs font-mono text-[#6B7280]">
                  {selectedExec.id} · 总耗时 {selectedExec.durationMs}ms
                </div>
              </div>
              <button type="button" onClick={() => setSelectedExec(null)} className="text-[#6B7280] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs">
              {selectedExec.steps.map((step, idx) => (
                <div
                  key={`${step.nodeId}-${idx}`}
                  className={`border rounded-lg p-3.5 space-y-2 ${
                    step.status === 'skipped'
                      ? 'border-dashed border-[#CBD5E1] bg-[#F8FAFC]'
                      : 'border-[#E5E7EB] bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="font-medium text-[#111827]">
                      {idx + 1}. {step.nodeName}{' '}
                      <span className="text-[11px] text-[#6B7280] font-normal">({step.nodeType})</span>
                    </div>
                    {step.status === 'skipped' ? (
                      <span className="px-2 py-0.5 rounded bg-[#E2E8F0] text-[#475569] text-[10px]">
                        已跳过
                      </span>
                    ) : (
                      <span className="text-[11px] tabular-nums text-[#059669]">{step.durationMs} ms</span>
                    )}
                  </div>
                  {step.input?.renderedPrompt && (
                    <div>
                      <div className="text-[11px] text-[#6B7280] mb-1">渲染后实际入参</div>
                      <pre className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-2 text-[11px] font-mono overflow-x-auto text-[#334155] whitespace-pre-wrap">
                        {step.input.renderedPrompt}
                      </pre>
                    </div>
                  )}
                  <div>
                    <div className="text-[11px] text-[#6B7280] mb-1">输出产物</div>
                    <pre className="bg-[#F9FAFB] border border-[#E5E7EB] rounded p-2.5 text-[11px] font-mono overflow-x-auto text-[#111827]">
                      {JSON.stringify(step.output, null, 2)}
                    </pre>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function WorkflowStudioView(props: WorkflowStudioViewProps) {
  return (
    <ReactFlowProvider>
      <WorkflowStudioInner {...props} />
    </ReactFlowProvider>
  );
}
