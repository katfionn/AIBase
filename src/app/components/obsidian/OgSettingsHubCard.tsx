import React from 'react';

export type OgAccentTone = 'blue' | 'purple' | 'orange' | 'emerald' | 'cyan' | 'neutral';

export interface OgSettingsHubTileItem {
  id: string;
  label: string;
  description?: string;
  icon: React.ReactNode;
  tileTone?: OgAccentTone;
  badge?: string;
  onClick: () => void;
}

interface OgSettingsHubCardProps {
  title: string;
  accent: 'blue' | 'purple' | 'orange' | 'cyan';
  items: OgSettingsHubTileItem[];
}

const PILL_CLASS: Record<OgSettingsHubCardProps['accent'], string> = {
  blue: 'bg-[#3b82f6] shadow-[0_0_12px_rgba(59,130,246,0.55)]',
  purple: 'bg-[#a855f7] shadow-[0_0_12px_rgba(168,85,247,0.55)]',
  orange: 'bg-[#f97316] shadow-[0_0_12px_rgba(249,115,22,0.55)]',
  cyan: 'bg-[#38bdf8] shadow-[0_0_12px_rgba(56,189,248,0.55)]',
};

const TILE_ICON_BOX_CLASS: Record<OgAccentTone, string> = {
  emerald:
    'bg-gradient-to-br from-emerald-500 to-emerald-600 text-white border-emerald-400/40 shadow-[0_8px_20px_rgba(16,185,129,0.28)]',
  blue:
    'bg-gradient-to-br from-blue-500/25 to-blue-600/20 text-sky-300 border-blue-400/30',
  purple:
    'bg-gradient-to-br from-purple-500/25 to-indigo-600/20 text-purple-300 border-purple-400/30',
  orange:
    'bg-gradient-to-br from-orange-500/25 to-amber-600/20 text-amber-300 border-amber-400/30',
  cyan:
    'bg-gradient-to-br from-cyan-500/25 to-sky-600/20 text-cyan-300 border-cyan-400/30',
  neutral:
    'bg-white/[0.06] text-[#cbd5e1] border-white/10 group-hover:bg-white/[0.1] group-hover:text-white',
};

export function OgSettingsHubCard({ title, accent, items }: OgSettingsHubCardProps) {
  return (
    <section className="og-card px-6 py-5 space-y-5">
      <div className="flex items-center gap-2.5 pb-3.5 border-b border-white/[0.08]">
        <span className={`w-1.5 h-5 rounded-full shrink-0 ${PILL_CLASS[accent]}`} />
        <h2 className="text-[15px] font-semibold tracking-tight text-[#e6e9f2]">{title}</h2>
      </div>

      <div className="flex flex-wrap items-start gap-7">
        {items.map((item) => {
          const tone = item.tileTone || 'neutral';
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              title={item.description || item.label}
              className="group flex flex-col items-center gap-2.5 w-[88px] text-center focus:outline-none cursor-pointer"
            >
              <div
                className={`relative w-[56px] h-[56px] rounded-[16px] border flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.34,1.36,0.64,1)] group-hover:-translate-y-1 group-hover:scale-[1.03] group-active:scale-95 group-hover:border-[#4d8eff]/65 group-hover:shadow-[0_12px_28px_rgba(77,142,255,0.26)] ${TILE_ICON_BOX_CLASS[tone]}`}
              >
                {item.icon}
                {item.badge && (
                  <span className="absolute -top-1.5 -right-1.5 px-1.5 py-0.5 rounded-full bg-[#4d8eff] text-[#001c46] font-bold text-[9px] font-mono leading-none border border-white/40 shadow-[0_2px_8px_rgba(77,142,255,0.45)]">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-xs font-medium text-[#cbd5e1] group-hover:text-white transition-colors leading-tight">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
