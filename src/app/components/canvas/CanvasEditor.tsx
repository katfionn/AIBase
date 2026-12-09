import { useState, useCallback, useRef } from 'react';
import { 
  ReactFlow, 
  Background, 
  Controls, 
  useNodesState, 
  useEdgesState,
  addEdge,
  Connection,
  Edge,
  NodeTypes,
  EdgeTypes,
  ReactFlowProvider,
  useReactFlow
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { BaseNode } from './nodes/BaseNode';
import { NodePalette } from './NodePalette';
import { PropertyPanel } from './PropertyPanel';
import { CanvasHeader } from './CanvasHeader';
import { AnimatedGradientEdge } from './edges/AnimatedGradientEdge';

// We map all dropped nodes to BaseNode for now, but give them specific data
const nodeTypes: NodeTypes = {
  input: BaseNode,
  output: BaseNode,
  llm: BaseNode,
  prompt: BaseNode,
  database: BaseNode,
  code: BaseNode,
  document: BaseNode,
  condition: BaseNode,
  'text-process': BaseNode,
  transform: BaseNode,
};

const edgeTypes: EdgeTypes = {
  animated: AnimatedGradientEdge,
};

const initialNodes = [
  {
    id: 'start-node',
    type: 'input',
    position: { x: 250, y: 150 },
    data: { 
      label: 'User Input', 
      description: 'Triggered by user message',
      color: '#3b82f6',
      outputs: [{ id: 'out-1__type__string', label: 'Message', type: 'string' }]
    },
  }
];

function CanvasFlowInner() {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isLeftPanelOpen, setIsLeftPanelOpen] = useState(true);
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);
  
  const { screenToFlowPosition } = useReactFlow();

  const onConnect = useCallback(
    (params: Connection | Edge) => setEdges((eds) => addEdge({ 
      ...params, 
      type: 'animated',
      style: { stroke: '#ffffff30', strokeWidth: 2 } 
    }, eds)),
    [setEdges]
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      const typeDataStr = event.dataTransfer.getData('application/reactflow');
      if (!typeDataStr) return;

      const typeData = JSON.parse(typeDataStr);
      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      // Define default ports based on node type for demonstration
      let inputs = [{ id: 'in-1__type__any', label: 'Input', type: 'any' }];
      let outputs = [{ id: 'out-1__type__any', label: 'Output', type: 'any' }];

      if (typeData.type === 'input') {
        inputs = [];
        outputs = [{ id: 'out-1__type__string', label: 'Output Text', type: 'string' }];
      } else if (typeData.type === 'output') {
        inputs = [{ id: 'in-1__type__string', label: 'Input Text', type: 'string' }];
        outputs = [];
      } else if (typeData.type === 'llm') {
        inputs = [
          { id: 'in-prompt__type__string', label: 'Prompt', type: 'string' },
          { id: 'in-context__type__string', label: 'Context', type: 'string' }
        ];
        outputs = [
          { id: 'out-text__type__string', label: 'Response', type: 'string' }
        ];
      } else if (typeData.type === 'database') {
        inputs = [{ id: 'in-query__type__string', label: 'Query', type: 'string' }];
        outputs = [{ id: 'out-data__type__object', label: 'Result Data', type: 'object' }];
      } else if (typeData.type === 'document') {
        inputs = [{ id: 'in-file__type__file', label: 'File', type: 'file' }];
        outputs = [{ id: 'out-text__type__string', label: 'Extracted Text', type: 'string' }];
      } else if (typeData.type === 'condition') {
        inputs = [{ id: 'in-val__type__any', label: 'Value to Test', type: 'any' }];
        outputs = [
          { id: 'out-true__type__any', label: 'True / Pass', type: 'any' },
          { id: 'out-false__type__any', label: 'False / Fail', type: 'any' }
        ];
      } else if (typeData.type === 'text-process') {
        inputs = [{ id: 'in-text__type__string', label: 'Text Input', type: 'string' }];
        outputs = [{ id: 'out-text__type__string', label: 'Processed Text', type: 'string' }];
      } else if (typeData.type === 'transform') {
        inputs = [{ id: 'in-data__type__object', label: 'Input Data', type: 'object' }];
        outputs = [{ id: 'out-data__type__object', label: 'Transformed Data', type: 'object' }];
      }

      const newNode = {
        id: `${typeData.type}-${Date.now()}`,
        type: typeData.type,
        position,
        data: {
          label: typeData.label,
          description: typeData.description,
          color: typeData.color,
          inputs,
          outputs,
          // Recreate icon in BaseNode based on type or just use standard mapping, 
          // For now we'll pass the type and let BaseNode handle it or we can just not pass icon in data.
        },
      };

      setNodes((nds) => nds.concat(newNode));
    },
    [screenToFlowPosition, setNodes]
  );

  const selectedNode = nodes.find(n => n.id === selectedNodeId) || null;

  const onNodeUpdate = useCallback((id: string, data: any) => {
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id === id) {
          return { ...n, data };
        }
        return n;
      })
    );
  }, [setNodes]);

  return (
    <div className="flex flex-col h-full w-full bg-[#0a0a0a] overflow-hidden">
      <CanvasHeader />
      
      <div className="flex flex-1 h-full overflow-hidden relative">
        <NodePalette 
          isOpen={isLeftPanelOpen} 
          onToggle={() => setIsLeftPanelOpen(!isLeftPanelOpen)} 
        />
        
        <div className="flex-1 h-full" ref={reactFlowWrapper}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onSelectionChange={(params) => {
              if (params.nodes.length > 0) {
                setSelectedNodeId(params.nodes[0].id);
                setIsRightPanelOpen(true);
              } else {
                setSelectedNodeId(null);
              }
            }}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            className="bg-[#0a0a0a]"
            minZoom={0.2}
          >
            <Background color="#ffffff20" gap={16} size={1} />
            <Controls 
              className="bg-black/50 border-white/10 fill-white" 
              showInteractive={false}
            />
          </ReactFlow>
        </div>

        {selectedNode && isRightPanelOpen && (
          <PropertyPanel 
            selectedNode={selectedNode} 
            onClose={() => setIsRightPanelOpen(false)}
            onNodeUpdate={onNodeUpdate}
          />
        )}
      </div>
    </div>
  );
}

export function CanvasEditor() {
  return (
    <ReactFlowProvider>
      <CanvasFlowInner />
    </ReactFlowProvider>
  );
}
