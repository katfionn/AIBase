import { useState } from 'react';
import { AlertTriangle, Check, Copy, ExternalLink, Info } from 'lucide-react';
import { toast } from 'sonner';

export interface InvokeErrorState {
  message: string;
  taskId?: string;
  errorCode?: string;
}

function getActionableHint(errorCode?: string): string {
  switch (errorCode) {
    case 'ERR_MODEL_CAPABILITY_DISABLED':
      return '该底模对应的能力项已在「模型管理 → 模型配置」中关闭，请前往重新开启该能力或移除依赖后重试。';
    case 'ERR_MODEL_PARAM_DISABLED':
      return '请求显式传入了已被模型配置禁用或删除的超参数，请移除该参数或在「模型管理 → 模型配置」重新启用。';
    case 'ERR_MISSING_CHANNEL_SECRET':
      return '请前往「模型管理 → 供应商渠道」检查该模型绑定的启用渠道是否已填写并保存有效的 API Key，保存后重试。';
    case 'ERR_NO_CHANNEL':
      return '请前往「模型管理 → 供应商渠道」将该模型加入一个已启用的渠道，并配置对应 API Key。';
    case 'ERR_CONTENT_POLICY':
      return '请求内容命中平台安全拦截规则，可在「安全与合规」中查看或调整对应规则。';
    case 'ERR_UPSTREAM_FAILED':
      return '上游模型接口返回错误，请核对渠道代理地址、模型 ID 拼写、渠道余额及超参数兼容性。';
    default:
      return '可复制下方任务 ID 前往「应用与任务 → 任务管理」查看完整报错上下文与链路信息。';
  }
}

export function ModelInvokeErrorCard({
  error,
  compact = false,
}: {
  error: InvokeErrorState;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyTaskId = async () => {
    if (!error.taskId) return;
    try {
      await navigator.clipboard.writeText(error.taskId);
      setCopied(true);
      toast.success(`已复制任务 ID：${error.taskId}`);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.success(`任务 ID：${error.taskId}`);
    }
  };

  return (
    <div
      className={`rounded-lg border border-red-200 bg-red-50/80 text-red-900 ${
        compact ? 'p-3 space-y-2' : 'p-4 space-y-2.5'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-red-800">模型调用失败</span>
            {error.errorCode && (
              <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-mono text-[10px]">
                {error.errorCode}
              </span>
            )}
          </div>
          <p className="text-xs text-red-800/90 leading-relaxed break-words">{error.message}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-red-200/70">
        <span className="text-[11px] text-red-700/90 leading-relaxed">{getActionableHint(error.errorCode)}</span>
        {error.taskId && (
          <button
            type="button"
            onClick={handleCopyTaskId}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-red-200 text-red-700 hover:bg-red-50 font-mono text-[11px] font-medium shrink-0 cursor-pointer"
          >
            <span>任务 ID: {error.taskId}</span>
            {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          </button>
        )}
      </div>
    </div>
  );
}

export function DemoFallbackNotice({
  reason,
  channelName,
}: {
  reason?: string;
  channelName?: string;
}) {
  return (
    <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-start gap-2 leading-relaxed">
      <Info className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
      <div>
        <span className="font-medium">Demo 降级模拟输出</span>
        {channelName ? `（渠道：${channelName}）` : ''}
        {reason ? `：${reason}。` : '：当前未能连接真实上游渠道。'}
        在「模型管理 → 供应商渠道」填入真实 API Key 后，Demo 模式将优先发起真实模型请求。
      </div>
    </div>
  );
}

export function MediaPreviewBlock({
  mediaUrl,
  category,
}: {
  mediaUrl: string;
  category?: 'text' | 'img' | 'audio' | 'video';
}) {
  if (!mediaUrl) return null;
  const isImage = category === 'img' || /^data:image\//i.test(mediaUrl) || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(mediaUrl);
  const isAudio = category === 'audio' || /^data:audio\//i.test(mediaUrl) || /\.(mp3|wav|ogg|flac|m4a)(\?|$)/i.test(mediaUrl);
  const isVideo = category === 'video' || /^data:video\//i.test(mediaUrl) || /\.(mp4|webm|mov)(\?|$)/i.test(mediaUrl);

  if (isImage) {
    return (
      <div className="mt-2.5 rounded-lg overflow-hidden border border-[#E5E7EB] bg-white">
        <img
          src={mediaUrl}
          alt="模型生成图片"
          className="w-full max-h-[320px] object-contain bg-[#F8FAFC]"
        />
        <div className="px-3 py-1.5 border-t border-[#F3F4F6] flex items-center justify-between text-[11px] text-[#6B7280]">
          <span>真实模型生成图像</span>
          <a
            href={mediaUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[#2563EB] hover:underline inline-flex items-center gap-1"
          >
            打开原图 <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    );
  }
  if (isAudio) {
    return (
      <div className="mt-2.5 p-3 rounded-lg border border-[#E5E7EB] bg-white">
        <audio controls src={mediaUrl} className="w-full h-9" />
      </div>
    );
  }
  if (isVideo) {
    return (
      <div className="mt-2.5 rounded-lg overflow-hidden border border-[#E5E7EB] bg-black">
        <video controls src={mediaUrl} className="w-full max-h-[300px]" />
      </div>
    );
  }
  return null;
}
