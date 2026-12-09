import { Send, Paperclip, Mic } from 'lucide-react';

export function MessageInputPlaceholder() {
  return (
    <div className="border-t border-white/[0.08] bg-[#0a0a0a] p-4">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-end gap-2">
          {/* Attachment Button */}
          <button
            disabled
            className="p-2 rounded-lg hover:bg-white/[0.04] text-white/40 transition-colors flex-shrink-0 opacity-50 cursor-not-allowed"
            aria-label="附加文件"
          >
            <Paperclip className="w-5 h-5" />
          </button>

          {/* Input Area */}
          <div className="flex-1 bg-white/[0.04] border border-white/[0.08] rounded-lg px-4 py-3">
            <textarea
              disabled
              placeholder="输入消息...（占位符）"
              rows={1}
              className="w-full bg-transparent text-white placeholder:text-white/40 resize-none outline-none text-sm opacity-50 cursor-not-allowed"
            />
          </div>

          {/* Voice Input Button */}
          <button
            disabled
            className="p-2 rounded-lg hover:bg-white/[0.04] text-white/40 transition-colors flex-shrink-0 opacity-50 cursor-not-allowed"
            aria-label="语音输入"
          >
            <Mic className="w-5 h-5" />
          </button>

          {/* Send Button */}
          <button
            disabled
            className="p-2 rounded-lg bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 transition-colors flex-shrink-0 opacity-50 cursor-not-allowed"
            aria-label="发送"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>

        {/* Tips */}
        <div className="mt-2 flex items-center justify-center gap-4 text-xs text-white/40">
          <span>Press Enter 发送</span>
          <span>·</span>
          <span>Shift + Enter 换行</span>
        </div>
      </div>
    </div>
  );
}
