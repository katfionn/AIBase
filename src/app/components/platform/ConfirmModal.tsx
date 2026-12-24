import { AlertTriangle } from 'lucide-react';
import { OgCloseButton } from '../obsidian/OgCloseButton';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  note?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = '确认删除',
  cancelLabel = '取消',
  danger = true,
  note,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" data-og-immersive="true">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onCancel} />
      <div className="relative og-popover w-full max-w-[440px] overflow-hidden animate-in zoom-in-95">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                danger
                  ? 'bg-red-500/15 text-red-400 border border-red-400/25'
                  : 'bg-blue-500/15 text-blue-400 border border-blue-400/25'
              }`}
            >
              <AlertTriangle size={16} />
            </div>
            <h3 className="text-sm font-semibold text-[#e6e9f2]">{title}</h3>
          </div>
          <OgCloseButton onClick={onCancel} ariaLabel="关闭弹窗" />
        </div>

        <div className="px-5 py-4 space-y-2.5">
          <p className="text-sm text-[#cbd5e1] leading-relaxed">{description}</p>
          {note && (
            <p className="text-xs text-[#a6abba] bg-white/[0.04] border border-white/10 rounded-lg px-3 py-2">
              {note}
            </p>
          )}
        </div>

        <div className="px-5 py-3.5 bg-white/[0.03] border-t border-white/10 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium text-[#cbd5e1] bg-white/[0.05] border border-white/15 rounded-lg hover:bg-white/[0.1] transition-colors whitespace-nowrap cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 text-xs font-medium text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              danger ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
