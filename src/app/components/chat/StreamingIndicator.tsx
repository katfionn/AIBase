import { Square } from 'lucide-react';

interface StreamingIndicatorProps {
  onStop: () => void;
}

export function StreamingIndicator({ onStop }: StreamingIndicatorProps) {
  return (
    <div className="flex items-start gap-3">
      {/* AI Avatar */}
      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center flex-shrink-0">
        <span className="text-white text-xs">AI</span>
      </div>

      <div className="flex-1">
        {/* Thinking Animation */}
        <div className="flex items-center gap-2 px-4 py-3 bg-white/[0.04] border border-white/[0.08] rounded-2xl rounded-tl-sm">
          <span className="text-sm text-white/60">AI 正在思考</span>
          <div className="flex gap-1">
            <div
              className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-bounce"
              style={{ animationDelay: '0ms' }}
            />
            <div
              className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-bounce"
              style={{ animationDelay: '150ms' }}
            />
            <div
              className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-bounce"
              style={{ animationDelay: '300ms' }}
            />
          </div>
        </div>

        {/* Stop Button */}
        <div className="mt-2">
          <button
            onClick={onStop}
            className="flex items-center gap-2 px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 rounded-lg text-red-400 text-sm transition-colors"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            停止生成
          </button>
        </div>
      </div>
    </div>
  );
}
