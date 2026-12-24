import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface OgSelectOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

interface OgSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: OgSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  menuMinWidth?: number;
}

const SIZE_CLASSES: Record<NonNullable<OgSelectProps['size']>, string> = {
  xs: 'h-7 px-2.5 text-xs rounded-lg',
  sm: 'h-8 px-3 text-xs rounded-[10px]',
  md: 'h-9 px-3 text-xs rounded-[11px]',
};

export function OgSelect({
  value,
  onChange,
  options,
  placeholder = '请选择',
  ariaLabel,
  disabled = false,
  size = 'sm',
  className = '',
  menuMinWidth,
}: OgSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    placement: 'bottom' | 'top';
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(280, options.length * 36 + 16);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const placement: 'bottom' | 'top' =
      spaceBelow < estimatedHeight && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const width = Math.max(rect.width, menuMinWidth || 0);
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - width - 8)
    );
    const top =
      placement === 'bottom'
        ? rect.bottom + 6
        : Math.max(8, rect.top - Math.min(estimatedHeight, spaceAbove) - 6);
    setMenuPos({ top, left, width, placement });
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
    const selectedIdx = options.findIndex((o) => o.value === value && !o.disabled);
    setHighlightedIdx(selectedIdx >= 0 ? selectedIdx : 0);
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleScrollOrResize = () => computePosition();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIdx((prev) => {
          for (let i = 1; i <= options.length; i++) {
            const idx = (prev + i) % options.length;
            if (!options[idx]?.disabled) return idx;
          }
          return prev;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIdx((prev) => {
          for (let i = 1; i <= options.length; i++) {
            const idx = (prev - i + options.length) % options.length;
            if (!options[idx]?.disabled) return idx;
          }
          return prev;
        });
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (highlightedIdx >= 0 && options[highlightedIdx] && !options[highlightedIdx].disabled) {
          e.preventDefault();
          onChange(options[highlightedIdx].value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, highlightedIdx, options, onChange]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-open={open ? 'true' : 'false'}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`og-select-trigger ${SIZE_CLASSES[size]} ${className}`}
      >
        <span className={`truncate text-left flex-1 ${selectedOption ? 'text-[#e6e9f2]' : 'text-[#767d8e]'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown size={13} className="og-select-chevron" />
      </button>

      {open &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            data-placement={menuPos.placement}
            className="og-select-menu"
            style={{
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              minWidth: `${menuPos.width}px`,
              maxWidth: 'min(360px, 92vw)',
            }}
          >
            {options.map((opt, idx) => {
              const selected = opt.value === value;
              return (
                <button
                  key={`${opt.value}_${idx}`}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={opt.disabled}
                  data-selected={selected ? 'true' : 'false'}
                  data-highlighted={idx === highlightedIdx ? 'true' : 'false'}
                  onMouseEnter={() => setHighlightedIdx(idx)}
                  onClick={() => {
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className={`og-select-option ${opt.disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                >
                  <span className="truncate flex flex-col">
                    <span className="truncate">{opt.label}</span>
                    {opt.hint && (
                      <span className="text-[10px] text-[#767d8e] font-normal truncate">{opt.hint}</span>
                    )}
                  </span>
                  {selected && <Check size={13} className="text-[#4d8eff] shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
