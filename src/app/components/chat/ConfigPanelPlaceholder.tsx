import { Settings, Database, Zap } from 'lucide-react';

export function ConfigPanelPlaceholder() {
  return (
    <div className="flex flex-col h-full bg-[#0a0a0a] border-l border-white/[0.08]">
      {/* Header */}
      <div className="p-4 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 mb-1">
          <Settings className="w-4 h-4 text-white/60" />
          <h2 className="text-sm font-medium text-white">Agent 配置</h2>
        </div>
        <p className="text-xs text-white/40">对话参数和工具设置</p>
      </div>

      {/* Content Placeholder */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Section 1: Model Settings */}
        <div className="bg-white/[0.04] border border-white/[0.08] rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <Database className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-medium text-white">模型设置</h3>
          </div>
          <div className="space-y-2">
            <div className="h-8 bg-white/[0.04] rounded animate-pulse" />
            <div className="h-8 bg-white/[0.04] rounded animate-pulse" />
            <div className="h-8 bg-white/[0.04] rounded animate-pulse" />
          </div>
        </div>

        {/* Section 2: Tool Authorization */}
        <div className="bg-white/[0.04] border border-white/[0.08] rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <Zap className="w-4 h-4 text-yellow-400" />
            <h3 className="text-sm font-medium text-white">工具授权</h3>
          </div>
          <div className="space-y-2">
            <div className="h-6 bg-white/[0.04] rounded animate-pulse" />
            <div className="h-6 bg-white/[0.04] rounded animate-pulse" />
            <div className="h-6 bg-white/[0.04] rounded animate-pulse" />
            <div className="h-6 bg-white/[0.04] rounded animate-pulse" />
          </div>
        </div>

        {/* Placeholder Text */}
        <div className="text-center py-8">
          <p className="text-xs text-white/40">
            配置面板占位符 - 即将实现
          </p>
        </div>
      </div>
    </div>
  );
}
