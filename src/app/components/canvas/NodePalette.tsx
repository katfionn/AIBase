import { Database, LogIn, LogOut, MessageSquare, BrainCircuit, Code, FileText, Search, X, GitBranch, Type, Replace } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../utils/cn';

interface NodeType {
  type: string;
  label: string;
  icon: any;
  color: string;
  description: string;
}

interface NodeCategory {
  name: string;
  nodes: NodeType[];
}

export const NODE_CATEGORIES: NodeCategory[] = [
  {
    name: 'Input / Output',
    nodes: [
      { type: 'input', label: 'User Input', icon: LogIn, color: '#3b82f6', description: 'Entry point for data' },
      { type: 'output', label: 'Final Output', icon: LogOut, color: '#10b981', description: 'Exit point for results' },
    ]
  },
  {
    name: 'Models',
    nodes: [
      { type: 'llm', label: 'LLM Node', icon: BrainCircuit, color: '#8b5cf6', description: 'Language Model processing' },
      { type: 'prompt', label: 'Prompt Template', icon: MessageSquare, color: '#ec4899', description: 'Format inputs into prompts' },
    ]
  },
  {
    name: 'Logic & Data',
    nodes: [
      { type: 'condition', label: 'Condition Router', icon: GitBranch, color: '#f43f5e', description: 'Branch logic based on rules' },
      { type: 'text-process', label: 'Text Processing', icon: Type, color: '#eab308', description: 'Split, extract or format text' },
      { type: 'transform', label: 'Data Transform', icon: Replace, color: '#14b8a6', description: 'Map or convert JSON data' },
      { type: 'database', label: 'Database Query', icon: Database, color: '#f59e0b', description: 'Read/Write to DB' },
      { type: 'code', label: 'Custom Code', icon: Code, color: '#6366f1', description: 'Run JS/Python code' },
      { type: 'document', label: 'Document Reader', icon: FileText, color: '#f43f5e', description: 'Parse text files/PDFs' },
    ]
  }
];

export function NodePalette({ isOpen, onToggle }: { isOpen?: boolean; onToggle?: () => void }) {
  const [searchQuery, setSearchQuery] = useState('');

  const onDragStart = (event: React.DragEvent, nodeType: NodeType) => {
    event.dataTransfer.setData('application/reactflow', JSON.stringify(nodeType));
    event.dataTransfer.effectAllowed = 'move';
  };

  const filteredCategories = NODE_CATEGORIES.map(category => ({
    ...category,
    nodes: category.nodes.filter(node => 
      node.label.toLowerCase().includes(searchQuery.toLowerCase()) || 
      node.description.toLowerCase().includes(searchQuery.toLowerCase())
    )
  })).filter(category => category.nodes.length > 0);

  if (isOpen === false) {
    return (
      <div className="w-12 h-full border-r border-white/10 bg-black/40 backdrop-blur-md flex flex-col items-center py-4">
        <button 
          onClick={onToggle}
          className="p-1.5 rounded-md hover:bg-white/10 text-white/50 hover:text-white transition-colors mb-4"
        >
          <Search size={16} />
        </button>
        <div className="flex-1 flex flex-col gap-3 overflow-y-auto w-full px-2 hide-scrollbar">
          {NODE_CATEGORIES.flatMap(c => c.nodes).map(node => {
            const Icon = node.icon;
            return (
              <div 
                key={node.type}
                draggable
                onDragStart={(e) => onDragStart(e, node)}
                className="w-8 h-8 rounded-md bg-black/50 flex items-center justify-center border border-white/5 hover:bg-white/10 cursor-grab active:cursor-grabbing mx-auto"
                style={{ color: node.color }}
                title={node.label}
              >
                <Icon size={16} />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="w-64 h-full border-r border-white/10 bg-black/40 backdrop-blur-md flex flex-col transition-all duration-300">
      <div className="p-4 border-b border-white/10 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-white">Node Palette</h2>
          <p className="text-xs text-white/50 mt-1">Drag nodes to the canvas</p>
        </div>
        {onToggle && (
          <button 
            onClick={onToggle}
            className="p-1.5 rounded-md hover:bg-white/10 text-white/50 hover:text-white transition-colors"
          >
            <X size={16} />
          </button>
        )}
      </div>
      
      <div className="p-4 border-b border-white/10">
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40" />
          <input 
            type="text" 
            placeholder="Search nodes..." 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-black/50 border border-white/10 rounded-md pl-8 pr-3 py-1.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {filteredCategories.length === 0 ? (
          <div className="text-center text-xs text-white/40 mt-4">
            No nodes found
          </div>
        ) : (
          filteredCategories.map((category) => (
            <div key={category.name}>
              <h3 className="text-xs font-semibold text-white/40 uppercase tracking-wider mb-3">
                {category.name}
              </h3>
              <div className="space-y-2">
                {category.nodes.map((node) => {
                  const Icon = node.icon;
                  return (
                    <div
                      key={node.type}
                      draggable
                      onDragStart={(e) => onDragStart(e, node)}
                      className="flex items-center gap-3 p-2.5 rounded-lg border border-white/5 bg-white/5 hover:bg-white/10 hover:border-white/20 transition-all cursor-grab active:cursor-grabbing group"
                    >
                      <div 
                        className="flex items-center justify-center w-8 h-8 rounded-md bg-black/50 shrink-0"
                        style={{ color: node.color }}
                      >
                        <Icon size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white/90 group-hover:text-white truncate">
                          {node.label}
                        </div>
                        <div className="text-[10px] text-white/40 truncate">
                          {node.description}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
