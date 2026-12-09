import { useState } from 'react';
import { Copy, Check, Paperclip } from 'lucide-react';
import { Message } from './MessageStream';
import { copyToClipboard } from '../../utils/clipboard';

interface UserMessageProps {
  message: Message;
}

export function UserMessage({ message }: UserMessageProps) {
  const [isCopied, setIsCopied] = useState(false);

  const handleCopy = async () => {
    const success = await copyToClipboard(message.content);
    if (success) {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    }
  };

  const formatTime = (date: Date) => {
    return new Date(date).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="flex justify-end group">
      <div className="flex flex-col items-end max-w-[80%]">
        {/* Message Content */}
        <div className="relative bg-blue-500 text-white rounded-2xl rounded-tr-sm px-4 py-3">
          {/* Attachments */}
          {message.attachments && message.attachments.length > 0 && (
            <div className="mb-2 space-y-2">
              {message.attachments.map((file) => (
                <div
                  key={file.id}
                  className="flex items-center gap-2 p-2 bg-white/10 rounded-lg"
                >
                  <Paperclip className="w-4 h-4 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate">{file.name}</p>
                    <p className="text-xs text-white/60">
                      {(file.size / 1024).toFixed(1)} KB
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Text Content */}
          <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">
            {message.content}
          </div>

          {/* Copy Button (hover) */}
          <button
            onClick={handleCopy}
            className="absolute -left-10 top-2 p-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.12] text-white opacity-0 group-hover:opacity-100 transition-opacity"
            aria-label="复制消息"
          >
            {isCopied ? (
              <Check className="w-4 h-4 text-green-400" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Timestamp */}
        <div className="mt-1 px-1">
          <span className="text-xs text-white/40">{formatTime(message.timestamp)}</span>
        </div>
      </div>
    </div>
  );
}
