import { useState } from 'react';
import { ArrowLeft, Monitor, RotateCcw, Save, Type, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_UI_PREFERENCES,
  loadUiPreferences,
  saveInterfaceScalePreferences,
} from '../utils/uiPreferences';

const UI_SCALE_PRESETS = [
  { value: 90, label: '90% 紧凑' },
  { value: 100, label: '100% 标准' },
  { value: 110, label: '110% 舒适' },
  { value: 115, label: '115% 大屏' },
];

const FONT_SCALE_PRESETS = [
  { value: 90, label: '90% 偏小' },
  { value: 100, label: '100% 默认' },
  { value: 110, label: '110% 偏大' },
  { value: 120, label: '120% 超大' },
];

export function InterfaceCustomizeView({ onClose }: { onClose: () => void }) {
  const initial = loadUiPreferences();
  const [uiScale, setUiScale] = useState<number>(initial.uiScale);
  const [fontScale, setFontScale] = useState<number>(initial.fontScale);

  const handleSaveAndReload = () => {
    saveInterfaceScalePreferences(uiScale, fontScale);
    toast.success('界面自定义设置已保存，正在刷新页面以全量生效...');
    window.setTimeout(() => {
      window.location.reload();
    }, 180);
  };

  const handleReset = () => {
    setUiScale(DEFAULT_UI_PREFERENCES.uiScale);
    setFontScale(DEFAULT_UI_PREFERENCES.fontScale);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="og-card px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-[#cbd5e1] cursor-pointer transition-colors"
            aria-label="返回工作台"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-base font-semibold text-[#e6e9f2]">界面自定义</h1>
            <p className="text-xs text-[#a6abba] mt-0.5">
              自定义控制台整体显示缩放比例与全局文字字号，点击保存后自动刷新生效
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="px-3.5 py-2 text-xs text-[#cbd5e1] border border-white/15 rounded-lg hover:bg-white/[0.06] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            恢复默认
          </button>
          <button
            type="button"
            onClick={handleSaveAndReload}
            className="px-4 py-2 text-xs font-medium bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            保存设置
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* 1. 界面缩放比例 */}
        <section className="og-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#2563eb]/20 border border-[#60a5fa]/30 text-[#60a5fa] flex items-center justify-center">
                <Monitor className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#e6e9f2]">界面缩放比例</h2>
                <p className="text-[11px] text-[#767d8e]">整体调节布局密度与控件尺寸</p>
              </div>
            </div>
            <span className="font-mono text-sm font-semibold text-[#38bdf8] tabular-nums">{uiScale}%</span>
          </div>

          <input
            type="range"
            min={85}
            max={120}
            step={5}
            value={uiScale}
            onChange={(e) => setUiScale(Number(e.target.value))}
            aria-label="界面缩放比例"
            className="w-full accent-[#4d8eff] cursor-pointer"
          />

          <div className="flex justify-between text-[11px] font-mono text-[#767d8e]">
            <span>85%</span>
            <span>100%</span>
            <span>120%</span>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            {UI_SCALE_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => setUiScale(preset.value)}
                className={`px-3 py-2 rounded-lg text-xs border transition-colors cursor-pointer ${
                  uiScale === preset.value
                    ? 'bg-[#2563eb]/20 border-[#60a5fa]/50 text-[#e6e9f2] font-medium'
                    : 'bg-white/[0.03] border-white/10 text-[#a6abba] hover:bg-white/[0.06]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </section>

        {/* 2. 字体大小调节 */}
        <section className="og-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#6366f1]/20 border border-[#818cf8]/30 text-[#a5b4fc] flex items-center justify-center">
                <Type className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#e6e9f2]">全局字体大小</h2>
                <p className="text-[11px] text-[#767d8e]">独立调节表格、正文与代码字号</p>
              </div>
            </div>
            <span className="font-mono text-sm font-semibold text-[#a5b4fc] tabular-nums">{fontScale}%</span>
          </div>

          <input
            type="range"
            min={85}
            max={125}
            step={5}
            value={fontScale}
            onChange={(e) => setFontScale(Number(e.target.value))}
            aria-label="全局字体大小"
            className="w-full accent-[#6366f1] cursor-pointer"
          />

          <div className="flex justify-between text-[11px] font-mono text-[#767d8e]">
            <span>85%</span>
            <span>100%</span>
            <span>125%</span>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            {FONT_SCALE_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => setFontScale(preset.value)}
                className={`px-3 py-2 rounded-lg text-xs border transition-colors cursor-pointer ${
                  fontScale === preset.value
                    ? 'bg-[#6366f1]/20 border-[#818cf8]/50 text-[#e6e9f2] font-medium'
                    : 'bg-white/[0.03] border-white/10 text-[#a6abba] hover:bg-white/[0.06]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* 实时效果预览 */}
      <section className="og-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#e6e9f2] inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#38bdf8]" />
            实时预览（缩放 {uiScale}% · 字体 {fontScale}%）
          </span>
          <span className="text-[11px] text-[#767d8e]">点击右上角「保存设置」后立即应用并刷新</span>
        </div>

        <div className="og-subcard p-4 overflow-hidden">
          <div
            style={{
              fontSize: `${(14 * fontScale) / 100}px`,
              transform: `scale(${uiScale / 100})`,
              transformOrigin: 'top left',
            }}
            className="space-y-2.5 transition-all duration-150"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="font-semibold text-[#e6e9f2]">AIbase 模型与渠道控制面板</div>
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/30 text-[0.78em] font-mono">
                HEALTHY · 28ms
              </span>
            </div>
            <p className="text-[#a6abba] text-[0.88em] leading-relaxed">
              模型默认推理参数变更将实时同步至下游固定引用配置，历史调用快照保持不可变。
            </p>
            <div className="flex items-center gap-2 pt-1">
              <span className="px-3 py-1 rounded-md bg-[#2563eb] text-white text-[0.82em] font-medium">
                主要操作按钮
              </span>
              <span className="px-3 py-1 rounded-md border border-white/15 text-[#cbd5e1] text-[0.82em] font-mono">
                gpt-4o · temperature=0.7
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
