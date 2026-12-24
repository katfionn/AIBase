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

export function OgSettingsHubCard({
  title,
  accent,
  items,
}: {
  title: string;
  accent: 'blue' | 'purple' | 'orange' | 'cyan';
  items: OgSettingsHubTileItem[];
}) {
  const pillMap = {
    blue: 'bg-[#3b82f6]',
    purple: 'bg-[#a855f7]',
    orange: 'bg-[#f97316]',
    cyan: 'bg-[#38bdf8]',
  };
  return (
    <section className="og-card px-6 py-5 space-y-5">
      <div className="flex items-center gap-2.5 pb-3.5 border-b border-white/[0.08]">
        <span className={`w-1.5 h-5 rounded-full ${pillMap[accent]}`} />
        <h2 className="text-[15px] font-semibold text-[#e6e9f2]">{title}</h2>
      </div>
      <div className="flex flex-wrap items-start gap-7">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className="group flex flex-col items-center gap-2.5 w-[88px] text-center cursor-pointer"
          >
            <div className="w-[56px] h-[56px] rounded-[16px] border border-white/10 bg-white/[0.06] flex items-center justify-center group-hover:-translate-y-0.5 transition-all">
              {item.icon}
            </div>
            <span className="text-xs font-medium text-[#cbd5e1] group-hover:text-white">{item.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
