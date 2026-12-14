import React from 'react';
import { Upload } from 'lucide-react';
import { toast } from 'sonner';
import { PRESET_APP_ICONS } from '../../utils/appIcons';
import { cropImageToSquareDataUrl } from '../../utils/imageCrop';

interface AppIconPickerProps {
  value: string;
  onChange: (url: string) => void;
  disabled?: boolean;
  compact?: boolean;
}

export function AppIconPicker({ value, onChange, disabled, compact }: AppIconPickerProps) {
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await cropImageToSquareDataUrl(file, 160);
      onChange(dataUrl);
      toast.success('图标已更新');
    } catch (err: any) {
      toast.error(err?.message || '图标处理失败');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-3.5">
        {value ? (
          <img
            src={value}
            alt="应用图标"
            className={`${compact ? 'w-12 h-12' : 'w-14 h-14'} rounded-xl object-cover border border-[#E5E7EB] shadow-xs shrink-0`}
          />
        ) : (
          <div
            className={`${compact ? 'w-12 h-12' : 'w-14 h-14'} rounded-xl bg-[#F8FAFC] border border-dashed border-[#CBD5E1] flex items-center justify-center text-[11px] text-[#94A3B8] shrink-0`}
          >
            1:1 图标
          </div>
        )}
        <div className="flex-1 min-w-0 space-y-1">
          {!disabled && (
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#D1D5DB] rounded-md text-xs font-medium text-[#374151] hover:bg-[#F9FAFB] cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5 text-[#6B7280]" />
              上传图片
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.ico,image/jpeg,image/png,image/x-icon"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          )}
          <div className="text-[11px] text-[#6B7280]">支持 JPG / PNG / ICO，自动居中裁剪为正方形</div>
        </div>
      </div>

      {!disabled && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] text-[#6B7280] mr-1">内置图标</span>
          {PRESET_APP_ICONS.map((preset) => {
            const active = value === preset.dataUrl;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChange(preset.dataUrl)}
                title={preset.label}
                className={`p-0.5 rounded-lg border transition-all cursor-pointer ${
                  active
                    ? 'border-[#2563EB] ring-2 ring-[#2563EB]/20 scale-105'
                    : 'border-transparent hover:border-[#CBD5E1]'
                }`}
              >
                <img src={preset.dataUrl} alt={preset.label} className="w-7 h-7 rounded-md block" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
