import React from 'react';

interface ProviderIconProps {
  provider: string;
  size?: 'xs' | 'sm' | 'md' | number;
  showTooltip?: boolean;
  className?: string;
}

function resolveSizeToken(size: ProviderIconProps['size']): 'xs' | 'sm' | 'md' {
  if (typeof size === 'number') {
    if (size <= 14) return 'xs';
    if (size <= 18) return 'sm';
    return 'md';
  }
  return size || 'sm';
}

interface ProviderStyle {
  bg: string;
  fg: string;
  border: string;
  svg: React.ReactNode;
}

const SIZE_CLASS: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'w-4 h-4 rounded-[4px]',
  sm: 'w-5 h-5 rounded-[5px]',
  md: 'w-6 h-6 rounded-md',
};

const SVG_SIZE: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'w-2.5 h-2.5',
  sm: 'w-3 h-3',
  md: 'w-3.5 h-3.5',
};

function normalizeProviderKey(provider: string): string {
  const p = (provider || '').trim().toLowerCase();
  if (p.includes('openai')) return 'openai';
  if (p.includes('anthropic') || p.includes('claude')) return 'anthropic';
  if (p.includes('火山') || p.includes('volc') || p.includes('ark') || p.includes('doubao') || p.includes('豆包')) return 'volcengine';
  if (p.includes('阿里') || p.includes('aliyun') || p.includes('dashscope') || p.includes('通义') || p.includes('qwen')) return 'aliyun';
  if (p.includes('google') || p.includes('gemini')) return 'google';
  if (p.includes('deepseek')) return 'deepseek';
  if (p.includes('可灵') || p.includes('kling') || p.includes('快手')) return 'kling';
  if (p.includes('openrouter')) return 'openrouter';
  if (p.includes('fireworks')) return 'fireworks';
  if (p.includes('one-api') || p.includes('new-api') || p.includes('聚合')) return 'oneapi';
  if (p.includes('自建') || p.includes('cluster') || p.includes('vllm') || p.includes('ollama')) return 'selfhosted';
  return 'default';
}

function getProviderStyle(key: string, provider: string, svgClass: string): ProviderStyle {
  switch (key) {
    case 'openai':
      return {
        bg: 'bg-emerald-50',
        fg: 'text-emerald-700',
        border: 'border-emerald-200/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={svgClass}>
            <circle cx="12" cy="12" r="3.5" />
            <path d="M12 2.5a4.5 4.5 0 0 1 4.2 6.1A4.5 4.5 0 0 1 19 16.5a4.5 4.5 0 0 1-7 3.6 4.5 4.5 0 0 1-7-3.6 4.5 4.5 0 0 1 2.8-7.9A4.5 4.5 0 0 1 12 2.5Z" />
          </svg>
        ),
      };
    case 'anthropic':
      return {
        bg: 'bg-amber-50',
        fg: 'text-amber-800',
        border: 'border-amber-200/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={svgClass}>
            <path d="M5 19L10.5 5h3L19 19" />
            <path d="M7.5 14h9" />
          </svg>
        ),
      };
    case 'volcengine':
      return {
        bg: 'bg-blue-50',
        fg: 'text-blue-700',
        border: 'border-blue-200/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={svgClass}>
            <path d="M3 19L9.5 6l4 7 2.5-4L21 19H3Z" />
            <path d="M9.5 6l1.8-2.5" />
          </svg>
        ),
      };
    case 'aliyun':
      return {
        bg: 'bg-orange-50',
        fg: 'text-orange-600',
        border: 'border-orange-200/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={svgClass}>
            <path d="M6.5 16.5A4 4 0 0 1 6 8.6 5.5 5.5 0 0 1 16.8 7a4.5 4.5 0 0 1 1.2 8.8" />
            <path d="M8.5 13h7" />
          </svg>
        ),
      };
    case 'google':
      return {
        bg: 'bg-sky-50',
        fg: 'text-sky-700',
        border: 'border-sky-200/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="currentColor" className={svgClass}>
            <path d="M12 2C12.7 7.1 16.9 11.3 22 12c-5.1.7-9.3 4.9-10 10-.7-5.1-4.9-9.3-10-10 5.1-.7 9.3-4.9 10-10Z" />
          </svg>
        ),
      };
    case 'deepseek':
      return {
        bg: 'bg-indigo-50',
        fg: 'text-indigo-700',
        border: 'border-indigo-200/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={svgClass}>
            <path d="M3 15c2-4 5.5-7 10-7 3.5 0 6.5 1.8 8 4.5-1.5 3-4.8 5.5-9.5 5.5-3.3 0-6.2-1.1-8.5-3Z" />
            <circle cx="15" cy="11.5" r="1" fill="currentColor" />
          </svg>
        ),
      };
    case 'kling':
      return {
        bg: 'bg-rose-50',
        fg: 'text-rose-700',
        border: 'border-rose-200/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={svgClass}>
            <rect x="3" y="5" width="14" height="14" rx="2.5" />
            <path d="M17 10l4-2.5v9L17 14" />
          </svg>
        ),
      };
    case 'openrouter':
      return {
        bg: 'bg-violet-50',
        fg: 'text-violet-700',
        border: 'border-violet-200/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={svgClass}>
            <circle cx="5" cy="12" r="2.2" />
            <circle cx="19" cy="6" r="2.2" />
            <circle cx="19" cy="18" r="2.2" />
            <path d="M7.2 11.2L16.8 6.8M7.2 12.8l9.6 4.4" />
          </svg>
        ),
      };
    case 'fireworks':
      return {
        bg: 'bg-fuchsia-50',
        fg: 'text-fuchsia-700',
        border: 'border-fuchsia-200/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={svgClass}>
            <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
          </svg>
        ),
      };
    case 'oneapi':
      return {
        bg: 'bg-teal-50',
        fg: 'text-teal-700',
        border: 'border-teal-200/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={svgClass}>
            <rect x="3" y="4" width="18" height="6" rx="1.5" />
            <rect x="3" y="14" width="18" height="6" rx="1.5" />
            <path d="M7 7h.01M7 17h.01" />
          </svg>
        ),
      };
    case 'selfhosted':
      return {
        bg: 'bg-slate-100',
        fg: 'text-slate-700',
        border: 'border-slate-300/80',
        svg: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={svgClass}>
            <rect x="4" y="4" width="16" height="16" rx="2" />
            <rect x="9" y="9" width="6" height="6" />
            <path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3" />
          </svg>
        ),
      };
    default: {
      const initial = (provider || 'M').trim().slice(0, 1).toUpperCase();
      return {
        bg: 'bg-slate-100',
        fg: 'text-slate-600',
        border: 'border-slate-200',
        svg: <span className="text-[10px] font-bold leading-none">{initial}</span>,
      };
    }
  }
}

export function ProviderIcon({
  provider,
  size = 'sm',
  showTooltip = true,
  className = '',
}: ProviderIconProps) {
  const token = resolveSizeToken(size);
  const key = normalizeProviderKey(provider);
  const style = getProviderStyle(key, provider, SVG_SIZE[token]);

  return (
    <span
      title={showTooltip ? `模型供应商：${provider}` : undefined}
      aria-label={provider}
      className={`inline-flex items-center justify-center shrink-0 border ${SIZE_CLASS[token]} ${style.bg} ${style.fg} ${style.border} ${className}`}
    >
      {style.svg}
    </span>
  );
}
