import { useState } from 'react';
import { Copy, Check, RotateCcw, ThumbsUp, ThumbsDown } from 'lucide-react';
import { Message } from './MessageStream';
import { ToolCallCard } from './ToolCallCard';
import { MarkdownRenderer } from './MarkdownRenderer';
import { copyToClipboard } from '../../utils/clipboard';

interface AssistantMessageProps {
  message: Message;
  onRegenerate?: () => void;
}

export function AssistantMessage({ message, onRegenerate }: AssistantMessageProps) {
  const [isCopied, setIsCopied] = useState(false);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);

  const handleCopy = async () => {
    const success = await copyToClipboard(message.content);
    if (success) {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    }
  };

  const handleFeedback = (type: 'up' | 'down') => {
    setFeedback(feedback === type ? null : type);
  };

  const formatTime = (date: Date) => {
    return new Date(date).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="flex justify-start group">
      <div className="flex flex-col items-start max-w-[80%]">
        {/* Avatar */}
        <div className="flex items-start gap-3 w-full">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center flex-shrink-0 mt-1">
            <span className="text-white text-xs">AI</span>
          </div>

          <div className="flex-1 min-w-0">
            {/* Tool Calls */}
            {message.toolCalls && message.toolCalls.length > 0 && (
              <div className="mb-3 space-y-2">
                {message.toolCalls.map((toolCall) => (
                  <ToolCallCard key={toolCall.id} toolCall={toolCall} />
                ))}
              </div>
            )}

            {/* Message Content */}
            <div className="relative bg-white/[0.04] border border-white/[0.08] rounded-2xl rounded-tl-sm px-4 py-3">
              {/* Text Content with Markdown rendering */}
              <div className="text-sm leading-relaxed">
                <MarkdownRenderer content={message.content} />
              </div>

              {/* Streaming Cursor */}
              {message.isStreaming && (
                <span className="inline-block w-1.5 h-4 bg-blue-500 ml-1 animate-pulse" />
              )}

              {/* Action Buttons (hover) */}
              <div className="absolute -right-12 top-2 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  onClick={handleCopy}
                  className="p-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.12] text-white/60 hover:text-white transition-colors"
                  aria-label="复制消息"
                >
                  {isCopied ? (
                    <Check className="w-4 h-4 text-green-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>

                {onRegenerate && (
                  <button
                    onClick={onRegenerate}
                    className="p-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.12] text-white/60 hover:text-white transition-colors"
                    aria-label="重新生成"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Footer: Timestamp + Tokens + Feedback */}
            <div className="mt-1 px-1 flex items-center gap-3">
              <span className="text-xs text-white/40">{formatTime(message.timestamp)}</span>

              {message.tokens && (
                <span className="text-xs text-white/40">
                  {message.tokens.input + message.tokens.output} tokens
                </span>
              )}

              {/* Feedback Buttons */}
              <div className="flex items-center gap-1 ml-auto opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  onClick={() => handleFeedback('up')}
                  className={`p-1 rounded hover:bg-white/[0.08] transition-colors ${
                    feedback === 'up' ? 'text-green-400' : 'text-white/40'
                  }`}
                  aria-label="点赞"
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleFeedback('down')}
                  className={`p-1 rounded hover:bg-white/[0.08] transition-colors ${
                    feedback === 'down' ? 'text-red-400' : 'text-white/40'
                  }`}
                  aria-label="点踩"
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
