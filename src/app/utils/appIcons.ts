// 统一内置应用图标库（1:1 矢量 SVG Data URL，零外部依赖）

export interface PresetAppIcon {
  id: string;
  label: string;
  color: string;
  dataUrl: string;
}

function makeSvgIcon(bg: string, inner: string): string {
  return (
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="${bg}"/>${inner}</svg>`
    )
  );
}

export const PRESET_APP_ICONS: PresetAppIcon[] = [
  {
    id: 'icon-text',
    label: '文本生成',
    color: '#2563EB',
    dataUrl: makeSvgIcon(
      '#2563EB',
      '<path d="M36 42h56M36 64h44M36 86h30" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round"/>'
    ),
  },
  {
    id: 'icon-img',
    label: '视觉生图',
    color: '#0D9488',
    dataUrl: makeSvgIcon(
      '#0D9488',
      '<circle cx="48" cy="46" r="10" fill="#FFFFFF"/><path d="M26 94l26-28 18 18 14-14 18 24H26z" fill="#CCFBF1"/>'
    ),
  },
  {
    id: 'icon-audio',
    label: '语音配音',
    color: '#D97706',
    dataUrl: makeSvgIcon(
      '#D97706',
      '<path d="M36 64v0M50 46v36M64 32v64M78 46v36M92 64v0" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round"/>'
    ),
  },
  {
    id: 'icon-video',
    label: '视频创作',
    color: '#4F46E5',
    dataUrl: makeSvgIcon('#4F46E5', '<polygon points="50,38 94,64 50,90" fill="#FFFFFF"/>'),
  },
  {
    id: 'icon-workflow',
    label: '流程编排',
    color: '#0284C7',
    dataUrl: makeSvgIcon(
      '#0284C7',
      '<rect x="26" y="48" width="24" height="24" rx="6" fill="#FFFFFF"/><rect x="78" y="28" width="24" height="24" rx="6" fill="#BAE6FD"/><rect x="78" y="74" width="24" height="24" rx="6" fill="#BAE6FD"/><path d="M50 60h14v-20h14M64 60v26h14" stroke="#FFFFFF" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
    ),
  },
  {
    id: 'icon-pipeline',
    label: '管道流水',
    color: '#059669',
    dataUrl: makeSvgIcon(
      '#059669',
      '<circle cx="34" cy="64" r="11" fill="#FFFFFF"/><circle cx="64" cy="64" r="11" fill="#A7F3D0"/><circle cx="94" cy="64" r="11" fill="#FFFFFF"/><path d="M45 64h8M75 64h8" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round"/>'
    ),
  },
  {
    id: 'icon-chat',
    label: '对话助手',
    color: '#7C3AED',
    dataUrl: makeSvgIcon(
      '#7C3AED',
      '<path d="M32 38h64a8 8 0 0 1 8 8v32a8 8 0 0 1-8 8H58l-18 14v-14h-8a8 8 0 0 1-8-8V46a8 8 0 0 1 8-8z" fill="#FFFFFF"/><circle cx="48" cy="62" r="5" fill="#7C3AED"/><circle cx="64" cy="62" r="5" fill="#7C3AED"/><circle cx="80" cy="62" r="5" fill="#7C3AED"/>'
    ),
  },
  {
    id: 'icon-data',
    label: '分析助手',
    color: '#E11D48',
    dataUrl: makeSvgIcon(
      '#E11D48',
      '<rect x="30" y="68" width="16" height="28" rx="4" fill="#FECDD3"/><rect x="56" y="48" width="16" height="48" rx="4" fill="#FFFFFF"/><rect x="82" y="32" width="16" height="64" rx="4" fill="#FDA4AF"/>'
    ),
  },
];

export const DEFAULT_ICON_BY_KEY: Record<string, string> = {
  text: PRESET_APP_ICONS[0].dataUrl,
  img: PRESET_APP_ICONS[1].dataUrl,
  audio: PRESET_APP_ICONS[2].dataUrl,
  video: PRESET_APP_ICONS[3].dataUrl,
  workflow: PRESET_APP_ICONS[4].dataUrl,
  pipeline: PRESET_APP_ICONS[5].dataUrl,
  chat: PRESET_APP_ICONS[6].dataUrl,
};
