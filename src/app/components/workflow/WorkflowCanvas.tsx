import { useCallback } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  Connection,
  Edge,
  Node,
  OnNodesChange,
  OnEdgesChange,
  OnConnect,
  applyNodeChanges,
  applyEdgeChanges,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

interface WorkflowCanvasProps {
  nodes: Node[];
  edges: Edge[];
  onNodesChange: OnNodesChange<Node>;
  onEdgesChange: OnEdgesChange<Edge>;
  onConnect: OnConnect;
  onNodeClick?: (event: React.MouseEvent, node: Node) => void;
  onDrop?: (event: React.DragEvent) => void;
  onDragOver?: (event: React.DragEvent) => void;
}

export function WorkflowCanvas({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onNodeClick,
  onDrop,
  onDragOver,
}: WorkflowCanvasProps) {
  return (
    <div className="w-full h-full bg-[#0a0a0a]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeClick={onNodeClick}
        onDrop={onDrop}
        onDragOver={onDragOver}
        fitView
        className="bg-[#0a0a0a]"
        // Style overrides for dark theme
        style={{
          background: '#0a0a0a',
        }}
      >
        <Background
          color="#ffffff"
          gap={16}
          size={1}
          style={{ opacity: 0.05 }}
        />
        <Controls
          className="bg-white/[0.08] border border-white/[0.08] rounded-lg overflow-hidden"
          style={{
            button: {
              backgroundColor: 'transparent',
              borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            },
          }}
        />
        <MiniMap
          className="bg-white/[0.08] border border-white/[0.08] rounded-lg"
          nodeColor={(node) => {
            // Color nodes based on type
            if (node.data?.category === 'trigger') return '#22c55e';
            if (node.data?.category === 'ai') return '#3b82f6';
            if (node.data?.category === 'tool') return '#a855f7';
            if (node.data?.category === 'logic') return '#eab308';
            if (node.data?.category === 'data') return '#06b6d4';
            return '#6b7280';
          }}
          maskColor="rgba(0, 0, 0, 0.6)"
        />
      </ReactFlow>
    </div>
  );
}
