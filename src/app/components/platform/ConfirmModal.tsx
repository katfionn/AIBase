import { useEffect } from 'react';
import { createPortal } from 'react-dom';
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
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="og-admin-root fixed inset-0 z-[95] flex items-center justify-center p-4 og-backdrop-enter"
      data-og-immersive="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="og-confirm-title"
    >
      <div className="absolute inset-0 bg-[#04060d]/72 backdrop-blur-sm" onClick={onCancel} />
      <div className="relative z-10 og-popover og-modal-enter w-full max-w-[448px] overflow-hidden">
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
                danger
                  ? 'bg-red-500/15 text-red-400 border border-red-400/30'
                  : 'bg-[#4d8eff]/15 text-[#4d8eff] border border-[#4d8eff]/30'
              }`}
            >
              <AlertTriangle size={17} />
            </div>
            <h3 id="og-confirm-title" className="text-[15px] font-semibold text-[#e6e9f2]">
              {title}
            </h3>
          </div>
          <OgCloseButton onClick={onCancel} ariaLabel="关闭弹窗" />
        </div>

        <div className="px-6 py-5 space-y-3">
          <p className="text-[13.5px] text-[#cbd5e1] leading-relaxed">{description}</p>
          {note && <div className="og-hint-box text-xs">{note}</div>}
        </div>

        <div className="px-6 py-4 bg-white/[0.025] border-t border-white/[0.08] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="og-btn-ghost h-9 px-4 text-xs font-medium whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`${danger ? 'og-btn-danger' : 'og-btn-primary'} h-9 px-4 text-xs whitespace-nowrap`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
