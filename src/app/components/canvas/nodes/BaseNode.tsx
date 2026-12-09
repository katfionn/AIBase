import { Handle, Position, Connection } from '@xyflow/react';
import { cn } from '../../../utils/cn';
import { IconMap } from './iconMap';

interface Port {
  id: string;
  label: string;
  type: string; // e.g., 'string', 'number', 'boolean', 'any'
}

export interface NodeData {
  label: string;
  description?: string;
  color?: string; // Hex color for the node header/accent
  inputs?: Port[];
  outputs?: Port[];
  [key: string]: any;
}

export function BaseNode({ data, selected, type }: { data: NodeData; selected?: boolean; type: string }) {
  const Icon = IconMap[type] || IconMap.default;
  const accentColor = data.color || '#3b82f6';

  // Basic validation for demonstration: prevent linking different types unless one is 'any'
  const isValidConnection = (connection: Connection) => {
    if (!connection.sourceHandle || !connection.targetHandle) return false;
    
    const sourceType = connection.sourceHandle.split('__type__')[1];
    const targetType = connection.targetHandle.split('__type__')[1];
    
    // 'any' can connect to anything
    if (sourceType === 'any' || targetType === 'any') return true;
    
    // Otherwise types must match
    return sourceType === targetType;
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'string': return 'bg-blue-400';
      case 'object': return 'bg-purple-400';
      case 'file': return 'bg-pink-400';
      case 'any': return 'bg-gray-400';
      default: return 'bg-emerald-400';
    }
  };

  return (
    <div
      className={cn(
        "min-w-[240px] rounded-xl border border-white/10 bg-[#0a0a0a]/80 backdrop-blur-md shadow-2xl transition-all duration-200",
        selected ? "border-blue-500/50 shadow-[0_0_15px_rgba(59,130,246,0.3)]" : "hover:border-white/20"
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 p-3 border-b border-white/10 bg-white/5 rounded-t-xl">
        <div className="flex items-center gap-3">
          <div 
            className="flex items-center justify-center w-8 h-8 rounded-lg text-white shadow-sm shrink-0"
            style={{ backgroundColor: `${accentColor}33`, color: accentColor }}
          >
            {Icon && <Icon size={16} />}
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-sm font-medium text-white truncate">{data.label}</span>
            {data.description && (
              <span className="text-xs text-white/50 truncate max-w-[130px]" title={data.description}>
                {data.description}
              </span>
            )}
          </div>
        </div>
        
        {/* Configuration Indicator */}
        {(type === 'llm' && data.model) && (
          <div className="text-[10px] bg-white/10 text-white/60 px-1.5 py-0.5 rounded border border-white/5">
            {data.model === 'gpt-4' ? 'GPT-4o' : data.model === 'claude-3' ? 'Claude 3.5' : 'Llama 3'}
          </div>
        )}
        {(type === 'database' && data.databaseType) && (
          <div className="text-[10px] bg-white/10 text-white/60 px-1.5 py-0.5 rounded border border-white/5 uppercase">
            {data.databaseType}
          </div>
        )}
        {(type === 'code' && data.language) && (
          <div className="text-[10px] bg-white/10 text-white/60 px-1.5 py-0.5 rounded border border-white/5 uppercase">
            {data.language}
          </div>
        )}
        {(type === 'text-process' && data.operation) && (
          <div className="text-[10px] bg-white/10 text-white/60 px-1.5 py-0.5 rounded border border-white/5 uppercase">
            {data.operation}
          </div>
        )}
        {(type === 'condition' && data.operator) && (
          <div className="text-[10px] bg-white/10 text-white/60 px-1.5 py-0.5 rounded border border-white/5 font-mono">
            {data.operator} {data.compareValue}
          </div>
        )}
      </div>

      {/* Body / Ports */}
      <div className="p-3 flex justify-between gap-4 relative min-h-[40px]">
        {/* Inputs */}
        <div className="flex flex-col gap-3 z-10 w-1/2">
          {data.inputs?.map((input) => (
            <div key={input.id} className="relative flex items-center h-5">
              <Handle
                type="target"
                position={Position.Left}
                id={input.id}
                isValidConnection={isValidConnection}
                className={cn("w-3 h-3 border-2 border-[#0a0a0a] !-left-[18px]", getTypeColor(input.type))}
              />
              <span className="text-xs text-white/70 ml-1 truncate">{input.label}</span>
            </div>
          ))}
        </div>

        {/* Outputs */}
        <div className="flex flex-col gap-3 items-end z-10 w-1/2">
          {data.outputs?.map((output) => (
            <div key={output.id} className="relative flex items-center h-5 justify-end">
              <span className="text-xs text-white/70 mr-1 truncate">{output.label}</span>
              <Handle
                type="source"
                position={Position.Right}
                id={output.id}
                isValidConnection={isValidConnection}
                className={cn("w-3 h-3 border-2 border-[#0a0a0a] !-right-[18px]", getTypeColor(output.type))}
              />
            </div>
          ))}
        </div>
        
        {/* Inline Previews based on node type */}
        {type === 'input' && (
          <div className="absolute inset-x-3 bottom-2 top-2 pointer-events-none flex items-center pr-16">
            <input 
              type="text" 
              placeholder="Test input..." 
              className="w-full bg-black/40 border border-white/10 rounded px-2 py-1 text-[10px] text-white/60 focus:outline-none focus:border-white/30 pointer-events-auto" 
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        )}

        {type === 'output' && (
          <div className="absolute inset-x-3 bottom-2 top-2 pointer-events-none flex items-center pl-16">
            <div className="w-full h-full bg-black/40 border border-white/10 rounded border-dashed flex items-center justify-center text-[10px] text-white/30">
              Result preview
            </div>
          </div>
        )}

        {type === 'document' && (
          <div className="absolute inset-x-3 bottom-2 top-2 pointer-events-none flex items-center justify-center">
             <div className="bg-black/40 border border-white/10 rounded px-2 py-1 text-[10px] text-white/50 border-dashed pointer-events-auto cursor-pointer hover:bg-white/5 transition-colors">
               + Upload PDF
             </div>
          </div>
        )}
      </div>
    </div>
  );
}
