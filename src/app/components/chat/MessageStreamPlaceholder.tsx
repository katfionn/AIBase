import { MessageSquare } from 'lucide-react';

export function MessageStreamPlaceholder() {
  return (
    <div className="flex-1 flex items-center justify-center bg-[#0a0a0a] border-y border-white/[0.08]">
      <div className="text-center px-8 max-w-md">
        <div className="w-16 h-16 rounded-full bg-gradient-to-br from-blue-500/20 to-purple-500/20 flex items-center justify-center mb-4 mx-auto">
          <MessageSquare className="w-8 h-8 text-blue-400" />
        </div>
        <h3 className="text-lg font-medium text-white mb-2">
          开始对话
        </h3>
        <p className="text-sm text-white/60">
          选择一个对话或创建新对话开始与 AI Agent 交流
        </p>
      </div>
    </div>
  );
}
