import { useEffect, useRef, useState } from 'react';
import { Settings, ChevronDown } from 'lucide-react';
import { UserMessage } from './UserMessage';
import { AssistantMessage } from './AssistantMessage';
import { StreamingIndicator } from './StreamingIndicator';

export type MessageRole = 'user' | 'assistant';

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: Date;
  isStreaming?: boolean;
  toolCalls?: ToolCall[];
  tokens?: {
    input: number;
    output: number;
  };
  attachments?: FileAttachment[];
}

export interface ToolCall {
  id: string;
  name: string;
  status: 'pending' | 'running' | 'success' | 'failed';
  input: Record<string, unknown>;
  output?: unknown;
  error?: string;
  duration?: number;
}

export interface FileAttachment {
  id: string;
  name: string;
  size: number;
  type: string;
  url: string;
}

interface MessageStreamProps {
  agentName: string;
  agentStatus: 'online' | 'offline';
  modelTier: string;
  messages: Message[];
  onOpenSettings: () => void;
  onStopGeneration?: () => void;
  onRegenerateMessage?: (messageId: string) => void;
}

export function MessageStream({
  agentName,
  agentStatus,
  modelTier,
  messages,
  onOpenSettings,
  onStopGeneration,
  onRegenerateMessage,
}: MessageStreamProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [isNearBottom, setIsNearBottom] = useState(true);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (isNearBottom) {
      scrollToBottom();
    }
  }, [messages, isNearBottom]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // Check if user is near bottom
  const handleScroll = () => {
    if (!containerRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = containerRef.current;
    const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
    const nearBottom = distanceFromBottom < 100;

    setIsNearBottom(nearBottom);
    setShowScrollButton(!nearBottom);
  };

  // Check if any message is streaming
  const isStreaming = messages.some((m) => m.isStreaming);

  // Group messages by date
  const groupedMessages: { date: string; messages: Message[] }[] = [];
  let currentDate = '';

  messages.forEach((message) => {
    const messageDate = new Date(message.timestamp).toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    if (messageDate !== currentDate) {
      currentDate = messageDate;
      groupedMessages.push({ date: messageDate, messages: [message] });
    } else {
      groupedMessages[groupedMessages.length - 1].messages.push(message);
    }
  });

  return (
    <div className="flex flex-col h-full">
      {/* Header - Agent Info */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08] bg-[#0a0a0a]">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
            <span className="text-white text-sm font-medium">
              {agentName.charAt(0).toUpperCase()}
            </span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-medium text-white">{agentName}</h2>
              <div
                className={`w-2 h-2 rounded-full ${
                  agentStatus === 'online' ? 'bg-green-500' : 'bg-gray-500'
                }`}
              />
            </div>
            <p className="text-xs text-white/40">
              {modelTier === 'auto'
                ? '自动选择'
                : modelTier === 'high'
                ? '高性能模型'
                : modelTier === 'medium'
                ? '中等模型'
                : '轻量模型'}
            </p>
          </div>
        </div>

        <button
          onClick={onOpenSettings}
          className="p-2 rounded-lg hover:bg-white/[0.04] text-white/60 hover:text-white transition-colors"
          aria-label="打开设置"
        >
          <Settings className="w-5 h-5" />
        </button>
      </div>

      {/* Messages */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-6 py-4"
      >
        {groupedMessages.length === 0 ? (
          /* Empty State */
          <div className="flex items-center justify-center h-full">
            <div className="text-center max-w-md">
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-blue-500/20 to-purple-500/20 flex items-center justify-center mb-4 mx-auto">
                <span className="text-3xl">💬</span>
              </div>
              <h3 className="text-lg font-medium text-white mb-2">
                开始对话
              </h3>
              <p className="text-sm text-white/60">
                在下方输入框中发送消息，与 AI Agent 开始交流
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-6 max-w-4xl mx-auto">
            {groupedMessages.map((group, groupIndex) => (
              <div key={groupIndex}>
                {/* Date Separator */}
                <div className="flex items-center justify-center my-6">
                  <div className="px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                    <span className="text-xs text-white/40">{group.date}</span>
                  </div>
                </div>

                {/* Messages in this date group */}
                <div className="space-y-4">
                  {group.messages.map((message) => (
                    <div key={message.id}>
                      {message.role === 'user' ? (
                        <UserMessage message={message} />
                      ) : (
                        <AssistantMessage
                          message={message}
                          onRegenerate={
                            onRegenerateMessage
                              ? () => onRegenerateMessage(message.id)
                              : undefined
                          }
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {/* Streaming Indicator */}
            {isStreaming && onStopGeneration && (
              <StreamingIndicator onStop={onStopGeneration} />
            )}

            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Scroll to Bottom Button */}
      {showScrollButton && (
        <button
          onClick={scrollToBottom}
          className="fixed bottom-24 right-8 w-10 h-10 rounded-full bg-white/[0.08] border border-white/[0.08] hover:bg-white/[0.12] transition-colors flex items-center justify-center shadow-lg z-10"
          aria-label="滚动到底部"
        >
          <ChevronDown className="w-5 h-5 text-white/60" />
        </button>
      )}
    </div>
  );
}
