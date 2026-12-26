import { Settings, Trash2, Copy } from 'lucide-react';
import { Node } from '@xyflow/react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { GlassSelect } from '../obsidian/GlassSelect';

interface NodeConfigPanelProps {
  selectedNode: Node | null;
  onNodeUpdate?: (nodeId: string, data: any) => void;
  onNodeDelete?: (nodeId: string) => void;
  onNodeDuplicate?: (nodeId: string) => void;
}

export function NodeConfigPanel({
  selectedNode,
  onNodeUpdate,
  onNodeDelete,
  onNodeDuplicate,
}: NodeConfigPanelProps) {
  if (!selectedNode) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-[#0a0a0a] p-4">
        <Settings className="w-12 h-12 text-white/20 mb-3" />
        <p className="text-sm text-white/60 text-center">
          选择一个节点以查看和编辑配置
        </p>
      </div>
    );
  }

  const nodeData = selectedNode.data || {};
  const category = nodeData.category || 'unknown';

  const handleNameChange = (newName: string) => {
    onNodeUpdate?.(selectedNode.id, {
      ...nodeData,
      label: newName,
    });
  };

  return (
    <div className="flex flex-col h-full bg-[#0a0a0a]">
      {/* Header */}
      <div className="p-4 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 mb-1">
          <Settings className="w-4 h-4 text-white/60" />
          <h2 className="text-sm font-medium text-white">节点配置</h2>
        </div>
        <p className="text-xs text-white/40">{selectedNode.id}</p>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Node Name */}
        <div>
          <label className="block text-xs text-white/60 mb-2">节点名称</label>
          <Input
            value={nodeData.label || ''}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="输入节点名称"
          />
        </div>

        {/* Node Type Info */}
        <div className="p-3 bg-white/[0.04] border border-white/[0.08] rounded-lg">
          <p className="text-xs text-white/40 mb-1">节点类型</p>
          <p className="text-sm text-white">{nodeData.nodeType || '未知'}</p>
        </div>

        {/* Category-specific config */}
        {category === 'trigger' && (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-white">触发器配置</h3>
            <div className="p-3 bg-white/[0.04] border border-white/[0.08] rounded-lg">
              <p className="text-xs text-white/60 text-center">
                触发器配置 - 待实现
              </p>
            </div>
          </div>
        )}

        {category === 'ai' && (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-white">AI 配置</h3>
            <div>
              <label className="block text-xs text-white/60 mb-2">
                Prompt 模板
              </label>
              <textarea
                rows={6}
                placeholder="输入 Prompt 模板..."
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs text-white/60 mb-2">
                模型层级
              </label>
              <GlassSelect className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                <option value="auto">自动选择</option>
                <option value="high">高性能</option>
                <option value="medium">中等</option>
                <option value="low">低成本</option>
              </GlassSelect>
            </div>
          </div>
        )}

        {category === 'tool' && (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-white">工具配置</h3>
            <div className="p-3 bg-white/[0.04] border border-white/[0.08] rounded-lg">
              <p className="text-xs text-white/60 text-center">
                工具参数配置 - 待实现
              </p>
            </div>
          </div>
        )}

        {category === 'logic' && (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-white">逻辑配置</h3>
            <div>
              <label className="block text-xs text-white/60 mb-2">
                条件表达式
              </label>
              <textarea
                rows={4}
                placeholder="输入条件表达式..."
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        )}

        {/* Position Info (Debug) */}
        <div className="p-3 bg-white/[0.04] border border-white/[0.08] rounded-lg">
          <p className="text-xs text-white/40 mb-1">位置</p>
          <p className="text-xs text-white/60">
            X: {Math.round(selectedNode.position.x)}, Y:{' '}
            {Math.round(selectedNode.position.y)}
          </p>
        </div>
      </div>

      {/* Actions */}
      <div className="p-4 border-t border-white/[0.08] space-y-2">
        <Button
          variant="secondary"
          onClick={() => onNodeDuplicate?.(selectedNode.id)}
          className="w-full flex items-center justify-center gap-2"
        >
          <Copy className="w-4 h-4" />
          复制节点
        </Button>
        <Button
          variant="danger"
          onClick={() => onNodeDelete?.(selectedNode.id)}
          className="w-full flex items-center justify-center gap-2"
        >
          <Trash2 className="w-4 h-4" />
          删除节点
        </Button>
      </div>
    </div>
  );
}
