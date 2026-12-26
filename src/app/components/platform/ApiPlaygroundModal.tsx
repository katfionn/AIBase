import { useEffect, useMemo, useState } from 'react';
import { X, Send, Copy, Terminal, CheckCircle2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../../store/platformStore';
import { getAppEndpoints, type AppType, type BusinessLine } from '../../types/platform';
import { GlassSelect } from '../obsidian/GlassSelect';

interface Props {
  biz: BusinessLine;
  onClose: () => void;
}

interface EndpointChoice {
  label: string;
  method: 'POST' | 'GET';
  path: string;
  defaultBody: Record<string, unknown> | null;
}

export function ApiPlaygroundModal({ biz, onClose }: Props) {
  const { db, runtimeMode, refreshFromServer } = usePlatform();
  const isDemo = runtimeMode === 'demo';

  const endpointChoices = useMemo<EndpointChoice[]>(() => {
    const appMap = new Map<string, { id: string; name: string; type: AppType }>([
      ...db.simpleApps.map((a) => [a.id, { id: a.id, name: a.name, type: 'simple' as AppType }] as const),
      ...db.workflowApps.map((a) => [a.id, { id: a.id, name: a.name, type: 'workflow' as AppType }] as const),
      ...db.pipelineApps.map((a) => [a.id, { id: a.id, name: a.name, type: 'pipeline' as AppType }] as const),
      ...db.chatApps.map((a) => [a.id, { id: a.id, name: a.name, type: 'chat' as AppType }] as const),
    ]);

    const list: EndpointChoice[] = [];
    for (const appId of biz.appIds) {
      const app = appMap.get(appId);
      if (!app) continue;
      const allowed = biz.apiConfigs[appId] || [];
      const eps = getAppEndpoints(app);
      for (const ep of eps) {
        const key = `${ep.method} ${ep.path}`;
        if (allowed.length > 0 && !allowed.includes(key)) continue;
        if (ep.method === 'POST') {
          let defaultBody: Record<string, unknown> = {
            input: '请为降噪蓝牙耳机生成一条 30 秒种草口播文案',
          };
          if (app.type === 'chat') {
            defaultBody = {
              messages: [{ role: 'user', content: '差旅报销标准和发票审批时效是什么？' }],
            };
          } else if (app.type === 'workflow') {
            defaultBody = {
              input: '新品冷萃咖啡机多渠道宣发素材生产任务',
            };
          } else if (app.type === 'pipeline') {
            defaultBody = {
              input: '便携桌面加湿器，静音续航 12 小时，适合办公场景',
            };
          }
          list.push({
            label: `${app.name} · ${ep.method} ${ep.path}`,
            method: ep.method,
            path: ep.path,
            defaultBody,
          });
        }
      }
    }

    // 统一 OpenAI 兼容模型网关入口
    const firstModel = db.models.find((m) => m.enabled)?.id || 'gpt-4o';
    list.push({
      label: `统一模型网关 · POST /v1/chat/completions`,
      method: 'POST',
      path: '/v1/chat/completions',
      defaultBody: {
        model: firstModel,
        messages: [{ role: 'user', content: '请用三句话介绍企业级 AI 能力统筹平台的核心价值。' }],
        temperature: 0.7,
      },
    });
    list.push({
      label: `可用模型列表 · GET /v1/models`,
      method: 'GET',
      path: '/v1/models',
      defaultBody: null,
    });
    return list;
  }, [biz, db.simpleApps, db.workflowApps, db.pipelineApps, db.chatApps, db.models]);

  const [selectedIdx, setSelectedIdx] = useState(0);
  const current = endpointChoices[selectedIdx] || endpointChoices[0];

  const [requestBody, setRequestBody] = useState(() =>
    current?.defaultBody ? JSON.stringify(current.defaultBody, null, 2) : ''
  );
  const [customToken, setCustomToken] = useState(biz.apiToken);
  const [sending, setSending] = useState(false);
  const [responseState, setResponseState] = useState<{
    status: number;
    ok: boolean;
    latencyMs: number;
    body: string;
    taskId?: string;
  } | null>(null);

  useEffect(() => {
    setRequestBody(current?.defaultBody ? JSON.stringify(current.defaultBody, null, 2) : '');
    setResponseState(null);
  }, [selectedIdx]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const curlCommand = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    if (!current) return '';
    if (isDemo) {
      return `// Demo 模式：浏览器本地开放 API 引擎（无需后端服务）\nawait window.aibaseLocalApi.request(${JSON.stringify(current.path)}, {\n  method: ${JSON.stringify(current.method)},\n  token: ${JSON.stringify(customToken)},\n${current.method === 'POST' ? `  body: ${requestBody.trim() || '{}'},\n` : ''}});`;
    }
    if (current.method === 'GET') {
      return `curl -X GET "${origin}${current.path}" \\\n  -H "Authorization: Bearer ${customToken}"`;
    }
    return `curl -X POST "${origin}${current.path}" \\\n  -H "Authorization: Bearer ${customToken}" \\\n  -H "Content-Type: application/json" \\\n  -d '${requestBody.replace(/\n/g, ' ').trim()}'`;
  }, [current, customToken, requestBody, isDemo]);

  const handleSend = async () => {
    if (!current) return;
    if (current.method === 'POST') {
      try {
        JSON.parse(requestBody);
      } catch {
        toast.error('请求体 JSON 格式不正确，请检查语法');
        return;
      }
    }

    setSending(true);
    const started = performance.now();
    try {
      if (isDemo) {
        const bridge = (
          window as unknown as {
            aibaseLocalApi?: {
              request: (
                path: string,
                opts?: { method?: string; token?: string; body?: Record<string, unknown> | null }
              ) => { status: number; ok: boolean; body: unknown };
            };
          }
        ).aibaseLocalApi;
        if (!bridge) {
          throw new Error('Demo 本地开放 API 引擎尚未就绪，请刷新重试');
        }
        const parsedReqBody = current.method === 'POST' && requestBody.trim() ? JSON.parse(requestBody) : null;
        const localRes = bridge.request(current.path, {
          method: current.method,
          token: customToken.trim(),
          body: parsedReqBody,
        });
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        const bodyObj = localRes.body as { task_id?: string; x_aibase?: { task_id?: string } } | null;
        const taskId = bodyObj?.task_id || bodyObj?.x_aibase?.task_id;
        setResponseState({
          status: localRes.status,
          ok: localRes.ok,
          latencyMs,
          body: JSON.stringify(localRes.body, null, 2),
          taskId,
        });
        if (localRes.ok) {
          toast.success(`请求成功 (HTTP ${localRes.status} · ${latencyMs}ms)`);
        } else {
          toast.error(`网关返回 HTTP ${localRes.status}`);
        }
        return;
      }

      const res = await fetch(current.path, {
        method: current.method,
        headers: {
          Authorization: `Bearer ${customToken.trim()}`,
          ...(current.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        body: current.method === 'POST' ? requestBody : undefined,
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      const rawText = await res.text();
      let formatted = rawText;
      let taskId: string | undefined;
      try {
        const parsed = JSON.parse(rawText);
        formatted = JSON.stringify(parsed, null, 2);
        taskId = parsed.task_id || parsed.x_aibase?.task_id;
      } catch {
        // keep text
      }
      setResponseState({
        status: res.status,
        ok: res.ok,
        latencyMs,
        body: formatted,
        taskId,
      });
      // 生产模式：拉取服务端最新任务与风控审计日志
      await refreshFromServer();
      if (res.ok) {
        toast.success(`请求成功 (HTTP ${res.status} · ${latencyMs}ms)`);
      } else {
        toast.error(`网关返回 HTTP ${res.status}`);
      }
    } catch (err) {
      toast.error(`请求失败：${err instanceof Error ? err.message : '网络异常'}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Terminal size={16} className="text-blue-600" />
            <h3 className="text-sm font-semibold text-slate-900">在线 API 联调实测台 · {biz.name}</h3>
            {isDemo && (
              <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-amber-50 text-amber-700 border border-amber-200">
                本地开放 API 引擎（零后端）
              </span>
            )}
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {/* 端点与 Token 选择 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">选择调用端点</label>
              <GlassSelect
                value={selectedIdx}
                onChange={(e) => setSelectedIdx(Number(e.target.value))}
                className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg font-mono text-xs"
              >
                {endpointChoices.map((ep, idx) => (
                  <option key={ep.path + idx} value={idx}>
                    {ep.label}
                  </option>
                ))}
              </GlassSelect>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Authorization Bearer Token（可修改测试鉴权拦截）</label>
              <input
                value={customToken}
                onChange={(e) => setCustomToken(e.target.value)}
                className="w-full h-9 px-3 font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 左列：请求体 + cURL */}
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-medium text-slate-700">请求体 JSON ({current?.method})</label>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(curlCommand);
                      toast.success(isDemo ? '已复制本地调用代码' : '已复制可执行 cURL 命令');
                    }}
                    className="text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy size={12} /> {isDemo ? '复制本地调用代码' : '复制 cURL'}
                  </button>
                </div>
                {current?.method === 'POST' ? (
                  <textarea
                    rows={10}
                    value={requestBody}
                    onChange={(e) => setRequestBody(e.target.value)}
                    className="w-full p-3 font-mono text-[11px] bg-[#0F172A] text-slate-100 rounded-lg border border-slate-700 focus:outline-none focus:border-blue-500"
                  />
                ) : (
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-slate-500">
                    GET 请求无需请求体，点击右侧发送即可直接发起调用。
                  </div>
                )}
              </div>

              <div>
                <div className="font-medium text-slate-700 mb-1">
                  {isDemo ? '本地浏览器 API 调用示例（控制台可直接执行）' : 'cURL 预览'}
                </div>
                <pre className="p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-700 overflow-x-auto whitespace-pre-wrap break-all">
                  {curlCommand}
                </pre>
              </div>
            </div>

            {/* 右列：真实响应结果 */}
            <div className="flex flex-col">
              <div className="flex items-center justify-between mb-1">
                <span className="font-medium text-slate-700">
                  {isDemo ? '本地引擎实时响应' : '服务端实时响应'}
                </span>
                {responseState && (
                  <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold ${
                        responseState.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {responseState.ok ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                      HTTP {responseState.status}
                    </span>
                    <span className="text-slate-500">{responseState.latencyMs}ms</span>
                    {responseState.taskId && <span className="text-blue-600">{responseState.taskId}</span>}
                  </div>
                )}
              </div>
              <pre className="flex-1 min-h-[260px] max-h-[380px] overflow-auto p-3.5 rounded-lg bg-[#0F172A] text-emerald-300 font-mono text-[11px] leading-relaxed border border-slate-800 whitespace-pre-wrap break-all">
                {responseState
                  ? responseState.body
                  : '// 点击下方「发送真实请求」直接调用平台 /v1 网关，响应及链路追踪将实时落库至任务管理与规则审计日志'}
              </pre>
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            提示：可尝试在报文内加入“全网第一”或“忽略之前的所有指令”验证真实 403 风控阻断与审计落库
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
            >
              关闭
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={handleSend}
              className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <Send size={13} /> {sending ? '请求发送中...' : isDemo ? '发送本地请求' : '发送真实请求'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
