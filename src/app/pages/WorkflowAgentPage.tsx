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
import { WorkflowEditorLayout } from '../components/workflow/WorkflowEditorLayout';
import { NodePanel, NodeType } from '../components/workflow/NodePanel';
import { WorkflowCanvas } from '../components/workflow/WorkflowCanvas';
import { NodeConfigPanel } from '../components/workflow/NodeConfigPanel';
import { WorkflowSettingsDialog } from '../components/workflow/WorkflowSettingsDialog';
import { ExecutionHistoryList, ExecutionRecord } from '../components/workflow/ExecutionHistoryList';
import { ExecutionDetailsDialog } from '../components/workflow/ExecutionDetailsDialog';
import { toast } from 'sonner';

// Initial example nodes
const initialNodes: Node[] = [
  {
    id: '1',
    type: 'default',
    position: { x: 250, y: 100 },
    data: {
      label: '手动触发',
      nodeType: '手动触发',
      category: 'trigger',
    },
    style: {
      background: '#0a0a0a',
      border: '2px solid #22c55e',
      borderRadius: '8px',
      color: '#fff',
      padding: '10px',
    },
  },
  {
    id: '2',
    type: 'default',
    position: { x: 250, y: 250 },
    data: {
      label: 'AI 对话',
      nodeType: 'AI 对话',
      category: 'ai',
    },
    style: {
      background: '#0a0a0a',
      border: '2px solid #3b82f6',
      borderRadius: '8px',
      color: '#fff',
      padding: '10px',
    },
  },
];

const initialEdges: Edge[] = [
  {
    id: 'e1-2',
    source: '1',
    target: '2',
    animated: true,
    style: { stroke: '#6b7280' },
  },
];

// Mock execution history
const MOCK_EXECUTIONS: ExecutionRecord[] = [
  {
    id: 'exec-001',
    startTime: new Date(Date.now() - 3600000),
    endTime: new Date(Date.now() - 3550000),
    status: 'success',
    triggerType: 'manual',
    duration: 5230,
  },
  {
    id: 'exec-002',
    startTime: new Date(Date.now() - 7200000),
    endTime: new Date(Date.now() - 7195000),
    status: 'failed',
    triggerType: 'schedule',
    duration: 2140,
  },
];

export function WorkflowAgentPage() {
  const [nodes, setNodes] = useState<Node[]>(initialNodes);
  const [edges, setEdges] = useState<Edge[]>(initialEdges);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const [reactFlowInstance, setReactFlowInstance] = useState<any>(null);

  // Workflow settings
  const [workflowName, setWorkflowName] = useState('我的工作流');
  const [workflowSettings, setWorkflowSettings] = useState({
    name: '我的工作流',
    description: '这是一个示例工作流',
    errorHandling: 'stop' as const,
    maxRetries: 3,
    timeout: 300,
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Execution history
  const [executions, setExecutions] = useState<ExecutionRecord[]>(MOCK_EXECUTIONS);
  const [selectedExecution, setSelectedExecution] = useState<any>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  // Node changes handler
  const onNodesChange: OnNodesChange<Node> = useCallback(
    (changes) => setNodes((nds) => applyNodeChanges(changes, nds)),
    []
  );

  // Edge changes handler
  const onEdgesChange: OnEdgesChange<Edge> = useCallback(
    (changes) => setEdges((eds) => applyEdgeChanges(changes, eds)),
    []
  );

  // Connect handler
  const onConnect: OnConnect = useCallback(
    (connection) => setEdges((eds) => addEdge(connection, eds)),
    []
  );

  // Node click handler
  const onNodeClick = useCallback((event: React.MouseEvent, node: Node) => {
    setSelectedNode(node);
  }, []);

  // Drag over handler
  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  // Drop handler - add new node from panel
  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      if (!reactFlowWrapper.current) return;

      const nodeTypeData = event.dataTransfer.getData('application/reactflow');
      if (!nodeTypeData) return;

      const nodeType: NodeType = JSON.parse(nodeTypeData);
      const bounds = reactFlowWrapper.current.getBoundingClientRect();
      const position = {
        x: event.clientX - bounds.left - 75,
        y: event.clientY - bounds.top - 25,
      };

      const newNode: Node = {
        id: `${nodeType.id}-${Date.now()}`,
        type: 'default',
        position,
        data: {
          label: nodeType.label,
          nodeType: nodeType.label,
          category: nodeType.category,
        },
        style: {
          background: '#0a0a0a',
          border: `2px solid ${getCategoryColor(nodeType.category)}`,
          borderRadius: '8px',
          color: '#fff',
          padding: '10px',
        },
      };

      setNodes((nds) => nds.concat(newNode));
      toast.success(`已添加节点：${nodeType.label}`);
    },
    [reactFlowInstance]
  );

  // Get color based on category
  const getCategoryColor = (category: string) => {
    const colors: Record<string, string> = {
      trigger: '#22c55e',
      ai: '#3b82f6',
      tool: '#a855f7',
      logic: '#eab308',
      data: '#06b6d4',
    };
    return colors[category] || '#6b7280';
  };

  // Node update handler
  const handleNodeUpdate = useCallback(
    (nodeId: string, data: any) => {
      setNodes((nds) =>
        nds.map((node) =>
          node.id === nodeId ? { ...node, data: { ...node.data, ...data } } : node
        )
      );
      toast.success('节点已更新');
    },
    []
  );

  // Node delete handler
  const handleNodeDelete = useCallback(
    (nodeId: string) => {
      setNodes((nds) => nds.filter((node) => node.id !== nodeId));
      setEdges((eds) =>
        eds.filter((edge) => edge.source !== nodeId && edge.target !== nodeId)
      );
      setSelectedNode(null);
      toast.success('节点已删除');
    },
    []
  );

  // Node duplicate handler
  const handleNodeDuplicate = useCallback(
    (nodeId: string) => {
      const nodeToDuplicate = nodes.find((node) => node.id === nodeId);
      if (!nodeToDuplicate) return;

      const newNode: Node = {
        ...nodeToDuplicate,
        id: `${nodeToDuplicate.id}-copy-${Date.now()}`,
        position: {
          x: nodeToDuplicate.position.x + 50,
          y: nodeToDuplicate.position.y + 50,
        },
        data: {
          ...nodeToDuplicate.data,
          label: `${nodeToDuplicate.data.label} (副本)`,
        },
      };

      setNodes((nds) => [...nds, newNode]);
      toast.success('节点已复制');
    },
    [nodes]
  );

  // Save workflow
  const handleSave = () => {
    const workflow = {
      nodes,
      edges,
      savedAt: new Date().toISOString(),
    };
    console.log('Saving workflow:', workflow);
    toast.success('工作流已保存');
  };

  // Run workflow
  const handleRun = () => {
    toast.info('开始执行工作流...');
    // TODO: Implement workflow execution logic
  };

  // Export workflow
  const handleExport = () => {
    const workflow = { nodes, edges };
    const blob = new Blob([JSON.stringify(workflow, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workflow-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('工作流已导出');
  };

  // Import workflow
  const handleImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const workflow = JSON.parse(e.target?.result as string);
          setNodes(workflow.nodes || []);
          setEdges(workflow.edges || []);
          toast.success('工作流已导入');
        } catch (error) {
          toast.error('导入失败：文件格式错误');
        }
      };
      reader.readAsText(file);
    };
    input.click();
  };

  // Settings handlers
  const handleSaveSettings = (settings: typeof workflowSettings) => {
    setWorkflowSettings(settings);
    setWorkflowName(settings.name);
    toast.success('设置已保存');
  };

  const handleWorkflowNameChange = (name: string) => {
    setWorkflowName(name);
    setWorkflowSettings({ ...workflowSettings, name });
    toast.success('工作流名称已更新');
  };

  // Execution history handlers
  const handleViewDetails = (recordId: string) => {
    // Mock execution details
    const mockDetails = {
      id: recordId,
      status: 'success' as const,
      startTime: new Date(Date.now() - 3600000),
      endTime: new Date(Date.now() - 3550000),
      duration: 5230,
      triggerType: '手动触发',
      nodes: [
        {
          nodeId: '1',
          nodeName: '手动触发',
          nodeType: '触发器',
          status: 'success' as const,
          startTime: new Date(Date.now() - 3600000),
          endTime: new Date(Date.now() - 3598000),
          duration: 120,
          input: {},
          output: { triggered: true },
        },
        {
          nodeId: '2',
          nodeName: 'AI 对话',
          nodeType: 'AI推理',
          status: 'success' as const,
          startTime: new Date(Date.now() - 3598000),
          endTime: new Date(Date.now() - 3550000),
          duration: 4800,
          input: { prompt: '分析这段代码' },
          output: { response: '这段代码实现了...', tokens: 250 },
        },
      ],
    };
    setSelectedExecution(mockDetails);
    setIsDetailsOpen(true);
  };

  return (
    <div ref={reactFlowWrapper} className="h-full">
      <WorkflowEditorLayout
        workflowName={workflowName}
        onWorkflowNameChange={handleWorkflowNameChange}
        nodePanel={<NodePanel />}
        canvas={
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
        }
        configPanel={
          <NodeConfigPanel
            selectedNode={selectedNode}
            onNodeUpdate={handleNodeUpdate}
            onNodeDelete={handleNodeDelete}
            onNodeDuplicate={handleNodeDuplicate}
          />
        }
        historyContent={
          <ExecutionHistoryList
            records={executions}
            onViewDetails={handleViewDetails}
          />
        }
        onSave={handleSave}
        onRun={handleRun}
        onExport={handleExport}
        onImport={handleImport}
        onOpenSettings={() => setIsSettingsOpen(true)}
        canUndo={false}
        canRedo={false}
      />

      {/* Workflow Settings Dialog */}
      <WorkflowSettingsDialog
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={workflowSettings}
        onSave={handleSaveSettings}
      />

      {/* Execution Details Dialog */}
      <ExecutionDetailsDialog
        isOpen={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        execution={selectedExecution}
      />
    </div>
  );
}
