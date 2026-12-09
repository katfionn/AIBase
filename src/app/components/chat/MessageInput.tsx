import { useState, useRef, KeyboardEvent, ChangeEvent, DragEvent } from 'react';
import { Send, Paperclip, X } from 'lucide-react';
import { FileAttachmentList, FileAttachmentData } from './FileAttachmentList';
import { MentionAutocomplete } from './MentionAutocomplete';

interface MessageInputProps {
  onSendMessage: (content: string, files: File[]) => void;
  disabled?: boolean;
  placeholder?: string;
}

const MAX_CHARS = 10000;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export function MessageInput({
  onSendMessage,
  disabled = false,
  placeholder = '输入消息...',
}: MessageInputProps) {
  const [message, setMessage] = useState('');
  const [attachments, setAttachments] = useState<FileAttachmentData[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [showMentions, setShowMentions] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [cursorPosition, setCursorPosition] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-resize textarea
  const handleInput = (e: ChangeEvent<HTMLTextAreaElement>) => {
    const textarea = e.target;
    const value = textarea.value;

    setMessage(value);

    // Auto-resize
    textarea.style.height = 'auto';
    const scrollHeight = textarea.scrollHeight;
    const maxHeight = 5 * 24; // 5 rows * 24px line height
    textarea.style.height = `${Math.min(scrollHeight, maxHeight)}px`;

    // Check for @ mentions
    const cursorPos = textarea.selectionStart;
    setCursorPosition(cursorPos);

    const textBeforeCursor = value.slice(0, cursorPos);
    const atIndex = textBeforeCursor.lastIndexOf('@');

    if (atIndex !== -1 && atIndex === textBeforeCursor.length - 1) {
      setShowMentions(true);
      setMentionQuery('');
    } else if (atIndex !== -1) {
      const afterAt = textBeforeCursor.slice(atIndex + 1);
      if (!afterAt.includes(' ')) {
        setShowMentions(true);
        setMentionQuery(afterAt);
      } else {
        setShowMentions(false);
      }
    } else {
      setShowMentions(false);
    }
  };

  // Handle keyboard shortcuts
  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }

    if (e.key === 'Escape') {
      setShowMentions(false);
    }
  };

  // Handle send message
  const handleSend = () => {
    if (disabled || (!message.trim() && attachments.length === 0)) return;

    const files = attachments.map((att) => att.file);
    onSendMessage(message.trim(), files);

    // Reset state
    setMessage('');
    setAttachments([]);
    setShowMentions(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  // Handle file selection
  const handleFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    addFiles(files);
    e.target.value = ''; // Reset input
  };

  // Add files
  const addFiles = (files: File[]) => {
    const newAttachments: FileAttachmentData[] = files.map((file) => ({
      id: `${Date.now()}-${Math.random()}`,
      file,
      name: file.name,
      size: file.size,
      type: file.type,
      uploadProgress: 100, // Mock: instant upload
    }));

    // Check file size
    const oversizedFiles = newAttachments.filter((att) => att.size > MAX_FILE_SIZE);
    if (oversizedFiles.length > 0) {
      alert(
        `以下文件超过 10MB 限制：\n${oversizedFiles.map((f) => f.name).join('\n')}`
      );
      return;
    }

    setAttachments([...attachments, ...newAttachments]);
  };

  // Remove attachment
  const handleRemoveAttachment = (id: string) => {
    setAttachments(attachments.filter((att) => att.id !== id));
  };

  // Handle drag and drop
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);

    const files = Array.from(e.dataTransfer.files);
    addFiles(files);
  };

  // Handle mention selection
  const handleMentionSelect = (filePath: string) => {
    const textBeforeCursor = message.slice(0, cursorPosition);
    const textAfterCursor = message.slice(cursorPosition);
    const atIndex = textBeforeCursor.lastIndexOf('@');

    const newMessage =
      textBeforeCursor.slice(0, atIndex) + `@${filePath} ` + textAfterCursor;

    setMessage(newMessage);
    setShowMentions(false);

    // Focus textarea
    setTimeout(() => {
      textareaRef.current?.focus();
      const newCursorPos = atIndex + filePath.length + 2;
      textareaRef.current?.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  };

  const charCount = message.length;
  const showCharCount = charCount > MAX_CHARS * 0.8;

  return (
    <div
      className="border-t border-white/[0.08] bg-[#0a0a0a] p-4"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="max-w-4xl mx-auto">
        {/* Drag overlay */}
        {isDragging && (
          <div className="absolute inset-0 bg-blue-500/10 border-2 border-dashed border-blue-500 rounded-lg flex items-center justify-center z-10">
            <div className="text-center">
              <Paperclip className="w-12 h-12 text-blue-400 mx-auto mb-2" />
              <p className="text-sm text-blue-400">拖放文件到这里</p>
            </div>
          </div>
        )}

        {/* File Attachments */}
        {attachments.length > 0 && (
          <div className="mb-3">
            <FileAttachmentList
              attachments={attachments}
              onRemove={handleRemoveAttachment}
            />
          </div>
        )}

        {/* Mention Autocomplete */}
        {showMentions && (
          <div className="mb-2">
            <MentionAutocomplete
              query={mentionQuery}
              onSelect={handleMentionSelect}
              onClose={() => setShowMentions(false)}
            />
          </div>
        )}

        {/* Input Area */}
        <div className="flex items-end gap-2 relative">
          {/* Attachment Button */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled}
            className="p-2 rounded-lg hover:bg-white/[0.04] text-white/60 hover:text-white transition-colors flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            aria-label="附加文件"
          >
            <Paperclip className="w-5 h-5" />
          </button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={handleFileSelect}
            className="hidden"
          />

          {/* Textarea */}
          <div className="flex-1 bg-white/[0.04] border border-white/[0.08] rounded-lg px-4 py-3 relative">
            <textarea
              ref={textareaRef}
              value={message}
              onChange={handleInput}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              disabled={disabled}
              rows={1}
              maxLength={MAX_CHARS}
              className="w-full bg-transparent text-white placeholder:text-white/40 resize-none outline-none text-sm leading-6 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ maxHeight: '120px', overflowY: 'auto' }}
            />

            {/* Character Count */}
            {showCharCount && (
              <div className="absolute bottom-1 right-2 text-xs text-white/40">
                {charCount} / {MAX_CHARS}
              </div>
            )}
          </div>

          {/* Send Button */}
          <button
            type="button"
            onClick={handleSend}
            disabled={disabled || (!message.trim() && attachments.length === 0)}
            className="p-2 rounded-lg bg-blue-500 hover:bg-blue-600 text-white transition-colors flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-500"
            aria-label="发送"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>

        {/* Tips */}
        <div className="mt-2 flex items-center justify-center gap-4 text-xs text-white/40">
          <span>Enter 发送</span>
          <span>·</span>
          <span>Shift + Enter 换行</span>
          <span>·</span>
          <span>@ 提及文件</span>
        </div>
      </div>
    </div>
  );
}
