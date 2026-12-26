import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

interface ParsedOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

function extractText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function collectOptions(children: React.ReactNode, group?: string, out: ParsedOption[] = []): ParsedOption[] {
  React.Children.forEach(children, (child) => {
    if (!child || typeof child !== 'object') return;
    if (Array.isArray(child)) {
      collectOptions(child, group, out);
      return;
    }
    if (!React.isValidElement<Record<string, unknown>>(child)) return;

    if (child.type === React.Fragment) {
      collectOptions(child.props.children as React.ReactNode, group, out);
      return;
    }

    if (child.type === 'optgroup') {
      const grpLabel = typeof child.props.label === 'string' ? child.props.label : undefined;
      collectOptions(child.props.children as React.ReactNode, grpLabel, out);
      return;
    }

    if (child.type === 'option') {
      const label = extractText(child.props.children as React.ReactNode).trim();
      const rawVal = child.props.value;
      const value = rawVal !== undefined && rawVal !== null ? String(rawVal) : label;
      out.push({
        value,
        label: label || value,
        disabled: Boolean(child.props.disabled),
        group,
      });
    }
  });
  return out;
}

function sanitizeTriggerClass(className = ''): string {
  const tokens = className.split(/\s+/).filter(Boolean);
  const kept = tokens.filter((t) => {
    if (
      /^(bg-white|bg-slate-50|bg-gray-50|bg-\[#(?:FFFFFF|fff|F9FAFB|F8FAFC|F3F4F6)\]|text-slate-[6789]00|text-gray-[6789]00|text-\[#(?:111827|374151|4B5563|6B7280|1E293B|334155)\]|border-slate-[123]00|border-gray-[123]00|border-\[#(?:D1D5DB|E5E7EB|CBD5E1|E2E8F0)\]|focus:border-|focus:ring-|focus:outline-none|disabled:bg-)/.test(
        t
      )
    ) {
      return false;
    }
    return true;
  });
  return kept.join(' ');
}

export interface GlassSelectProps {
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  id?: string;
  required?: boolean;
  'aria-label'?: string;
  'data-testid'?: string;
  children?: React.ReactNode;
}

export function GlassSelect({
  value,
  defaultValue,
  onChange,
  disabled = false,
  className = '',
  style,
  title,
  id,
  'aria-label': ariaLabel,
  'data-testid': dataTestId,
  children,
}: GlassSelectProps) {
  const options = useMemo(() => collectOptions(children), [children]);

  const isControlled = value !== undefined;
  const [uncontrolledVal, setUncontrolledVal] = useState<string>(() => {
    if (defaultValue !== undefined) return String(defaultValue);
    return options[0]?.value ?? '';
  });

  const currentVal = isControlled ? String(value ?? '') : uncontrolledVal;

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
    () => options.find((opt) => opt.value === currentVal) ?? options[0],
    [options, currentVal]
  );

  const emitChange = (nextVal: string) => {
    if (!isControlled) setUncontrolledVal(nextVal);
    if (onChange) {
      const synthetic = {
        target: { value: nextVal, id: id ?? '' },
        currentTarget: { value: nextVal, id: id ?? '' },
      } as unknown as React.ChangeEvent<HTMLSelectElement>;
      onChange(synthetic);
    }
  };

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(280, Math.max(44, options.length * 36 + 16));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const placement: 'bottom' | 'top' =
      spaceBelow < estimatedHeight && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const width = Math.max(rect.width, 136);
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
    const selectedIdx = options.findIndex((o) => o.value === currentVal && !o.disabled);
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
          emitChange(options[highlightedIdx].value);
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
  }, [open, highlightedIdx, options, currentVal]);

  const cleanedClass = useMemo(() => sanitizeTriggerClass(className), [className]);
  const hasExplicitSizing = /\b(h-|py-|p-|px-)/.test(cleanedClass);
  const isEmptySelection = selectedOption && selectedOption.value === '';

  let lastRenderedGroup: string | undefined;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        title={title}
        style={style}
        aria-label={ariaLabel || title}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-open={open ? 'true' : 'false'}
        data-testid={dataTestId}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`og-select-trigger ${hasExplicitSizing ? '' : 'h-8 px-2.5 text-xs'} ${cleanedClass}`}
      >
        <span
          className={`truncate text-left flex-1 ${
            !selectedOption || isEmptySelection ? 'text-[#8892a8]' : 'text-[#e6e9f2]'
          }`}
        >
          {selectedOption ? selectedOption.label : '请选择'}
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
            aria-label={ariaLabel || title}
            data-placement={menuPos.placement}
            className="og-select-menu"
            style={{
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              minWidth: `${menuPos.width}px`,
              maxWidth: 'min(420px, 92vw)',
            }}
          >
            {options.length === 0 ? (
              <div className="px-3 py-2 text-xs text-[#767d8e] text-center">暂无可选项</div>
            ) : (
              options.map((opt, idx) => {
                const selected = opt.value === currentVal;
                const showGroupHeader = opt.group && opt.group !== lastRenderedGroup;
                if (opt.group) lastRenderedGroup = opt.group;
                return (
                  <React.Fragment key={`${opt.value}_${idx}`}>
                    {showGroupHeader && (
                      <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#767d8e] select-none">
                        {opt.group}
                      </div>
                    )}
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={opt.disabled}
                      data-selected={selected ? 'true' : 'false'}
                      data-highlighted={idx === highlightedIdx ? 'true' : 'false'}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => {
                        if (opt.disabled) return;
                        emitChange(opt.value);
                        setOpen(false);
                        triggerRef.current?.focus();
                      }}
                      className={`og-select-option ${opt.disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {selected && <Check size={13} className="text-[#4d8eff] shrink-0" />}
                    </button>
                  </React.Fragment>
                );
              })
            )}
          </div>,
          document.body
        )}
    </>
  );
}
