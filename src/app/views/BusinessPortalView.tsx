import React, { useMemo, useState } from 'react';
import { ArrowLeft, Play, Send, ShieldAlert, CheckCircle2, Layers, Workflow, GitMerge, MessageSquare } from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import {
  evaluateGuardrailRules,
  type AppType,
  type BusinessLine,
  type TaskRecord,
} from '../types/platform';
import { DEFAULT_ICON_BY_KEY } from '../utils/appIcons';
import { executeAppDryRun, ProductionInvokeError } from '../services/dataAdapter';
import { formatDateTime } from '../utils/formatDate';
import {
  DemoFallbackNotice,
  MediaPreviewBlock,
  ModelInvokeErrorCard,
  type InvokeErrorState,
} from '../components/platform/ModelInvokeErrorCard';
import { GlassSelect } from '../components/obsidian/GlassSelect';

interface PortalAppItem {
  id: string;
  name: string;
  desc: string;
  iconUrl: string;
  type: AppType;
}

const TYPE_LABEL: Record<AppType, string> = {
  simple: '简单应用',
  workflow: '工作流',
  pipeline: '管道流',
  chat: '对话应用',
};

const TYPE_ICON: Record<AppType, React.ComponentType<{ className?: string }>> = {
  simple: Layers,
  workflow: Workflow,
  pipeline: GitMerge,
  chat: MessageSquare,
};

export function BusinessPortalView({ biz, onClose }: { biz: BusinessLine; onClose: () => void }) {
  const { db, runtimeMode, appendTask, upsertSimpleApp, upsertChatApp, upsertPipelineApp, upsertWorkflowApp, recordGuardrailHits, dispatchTaskAlert } =
    usePlatform();

  // 严格按业务线已开通的 appIds 动态开放固定应用入口
  const authorizedApps = useMemo<PortalAppItem[]>(() => {
    const idSet = new Set(biz.appIds);
    const list: PortalAppItem[] = [];
    for (const a of db.simpleApps) {
      if (idSet.has(a.id)) {
        list.push({
          id: a.id,
          name: a.name,
          desc: a.desc,
          iconUrl: a.iconUrl || DEFAULT_ICON_BY_KEY[a.capability.split('/')[0] || 'text'] || DEFAULT_ICON_BY_KEY.text,
          type: 'simple',
        });
      }
    }
    for (const a of db.chatApps) {
      if (idSet.has(a.id)) {
        list.push({
          id: a.id,
          name: a.name,
          desc: a.desc,
          iconUrl: a.iconUrl || DEFAULT_ICON_BY_KEY.chat,
          type: 'chat',
        });
      }
    }
    for (const a of db.pipelineApps) {
      if (idSet.has(a.id)) {
        list.push({
          id: a.id,
          name: a.name,
          desc: a.desc,
          iconUrl: a.iconUrl || DEFAULT_ICON_BY_KEY.pipeline,
          type: 'pipeline',
        });
      }
    }
    for (const a of db.workflowApps) {
      if (idSet.has(a.id)) {
        list.push({
          id: a.id,
          name: a.name,
          desc: a.desc,
          iconUrl: a.iconUrl || DEFAULT_ICON_BY_KEY.workflow,
          type: 'workflow',
        });
      }
    }
    return list;
  }, [biz.appIds, db.simpleApps, db.chatApps, db.pipelineApps, db.workflowApps]);

  const [selectedId, setSelectedId] = useState<string>(authorizedApps[0]?.id || '');
  const activeItem = authorizedApps.find((a) => a.id === selectedId) || authorizedApps[0] || null;

  const activeSimple = activeItem?.type === 'simple' ? db.simpleApps.find((a) => a.id === activeItem.id) || null : null;
  const activeChat = activeItem?.type === 'chat' ? db.chatApps.find((a) => a.id === activeItem.id) || null : null;
  const activePipeline = activeItem?.type === 'pipeline' ? db.pipelineApps.find((a) => a.id === activeItem.id) || null : null;
  const activeWorkflow = activeItem?.type === 'workflow' ? db.workflowApps.find((a) => a.id === activeItem.id) || null : null;

  const [mainInput, setMainInput] = useState('');
  const [customFields, setCustomFields] = useState<Record<string, string>>({});
  const [bizFieldValues, setBizFieldValues] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [resultText, setResultText] = useState<string>('');
  const [resultMediaUrl, setResultMediaUrl] = useState<string>('');
  const [resultFallbackReason, setResultFallbackReason] = useState<string>('');
  const [invokeError, setInvokeError] = useState<InvokeErrorState | null>(null);
  const [blockedReason, setBlockedReason] = useState<string>('');

  // 对话消息记录（按应用 ID 隔离）
  const [chatHistory, setChatHistory] = useState<
    Record<
      string,
      {
        role: 'user' | 'assistant';
        content: string;
        rag?: string[];
        errorState?: InvokeErrorState;
        fallbackReason?: string;
      }[]
    >
  >({});

  const handleRunStandardApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem) return;
    if (!mainInput.trim()) {
      toast.error('请输入内容');
      return;
    }

    if (activeSimple?.config?.inputFields) {
      for (const f of activeSimple.config.inputFields) {
        if (f.required && !(customFields[f.key] ?? f.defaultValue ?? '').trim()) {
          toast.error(`请填写「${f.label}」`);
          return;
        }
      }
    }

    setRunning(true);
    setBlockedReason('');
    setInvokeError(null);
    setResultMediaUrl('');
    setResultFallbackReason('');
    try {
      const capId =
        activeSimple?.config?.capabilityId ||
        activePipeline?.stages[0]?.capabilityId ||
        'text/gpt-4o-copywriting';
      const cap = db.capabilities.find((c) => c.id === capId);
      const guard = evaluateGuardrailRules(mainInput.trim(), db.guardrailRules, cap?.category);
      if (guard.matchedRules.length > 0) recordGuardrailHits(guard.matchedRules.map((r) => r.id));

      if (guard.blocked) {
        const failedTask: TaskRecord = {
          id: `TSK-${Date.now().toString().slice(-8)}`,
          createTime: formatDateTime(),
          appType: activeItem.type,
          appId: activeItem.id,
          appName: activeItem.name,
          businessLine: biz.name,
          status: 'failed',
          errorCode: 'ERR_CONTENT_POLICY',
          errorMessage: guard.blockReason || '命中安全拦截规则',
          durationMs: 40,
          inputSummary: mainInput.trim().slice(0, 80),
          modelId: cap?.baseModel,
        };
        appendTask(failedTask);
        dispatchTaskAlert(failedTask);
        setBlockedReason(guard.blockReason || '请求被安全规则拦截');
        setResultText('');
        toast.error('请求触发安全规则拦截');
        return;
      }

      const extraPairs = [
        ...Object.entries(customFields).filter(([, v]) => v),
        ...Object.entries(bizFieldValues).filter(([, v]) => v),
      ]
        .map(([k, v]) => `${k}=${v}`)
        .join('，');

      const res = await executeAppDryRun(runtimeMode, {
        appType: activeItem.type,
        appId: activeItem.id,
        appName: activeItem.name,
        capabilityId: capId,
        modelId: cap?.baseModel,
        businessLine: biz.name,
        userInput: guard.sanitizedText,
        promptPreview: extraPairs ? `[参数：${extraPairs}] ${guard.sanitizedText}` : guard.sanitizedText,
        demoDb: db,
      });

      appendTask(res.task);
      if (activeSimple) upsertSimpleApp({ ...activeSimple, calls: activeSimple.calls + 1 });
      if (activePipeline) upsertPipelineApp({ ...activePipeline, runs: activePipeline.runs + 1 });
      if (activeWorkflow) upsertWorkflowApp({ ...activeWorkflow, runs: activeWorkflow.runs + 1 });

      setResultText(res.output);
      setResultMediaUrl(res.mediaUrl || '');
      setResultFallbackReason(res.isFallbackMock ? res.fallbackReason || '真实渠道请求失败' : '');
      toast.success(`执行完成，任务已归属至「${biz.name}」`);
    } catch (err) {
      setResultText('');
      if (err instanceof ProductionInvokeError) {
        if (err.task) appendTask(err.task);
        setInvokeError({ message: err.message, taskId: err.taskId, errorCode: err.errorCode });
        toast.error(err.taskId ? `调用失败（任务 ID: ${err.taskId}）` : err.message);
      } else {
        const msg = err instanceof Error ? err.message : '执行失败';
        setInvokeError({ message: msg });
        toast.error(msg);
      }
    } finally {
      setRunning(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChat || !mainInput.trim() || running) return;
    const text = mainInput.trim();
    setMainInput('');
    setChatHistory((prev) => ({
      ...prev,
      [activeChat.id]: [...(prev[activeChat.id] || []), { role: 'user', content: text }],
    }));

    setRunning(true);
    try {
      const cap = db.capabilities.find((c) => c.id === activeChat.capabilityId);
      const guard = evaluateGuardrailRules(text, db.guardrailRules, 'text');
      if (guard.matchedRules.length > 0) recordGuardrailHits(guard.matchedRules.map((r) => r.id));

      if (guard.blocked) {
        const failedTask: TaskRecord = {
          id: `TSK-${Date.now().toString().slice(-8)}`,
          createTime: formatDateTime(),
          appType: 'chat',
          appId: activeChat.id,
          appName: activeChat.name,
          businessLine: biz.name,
          status: 'failed',
          errorCode: 'ERR_CONTENT_POLICY',
          errorMessage: guard.blockReason || '命中安全规则',
          durationMs: 36,
          inputSummary: text.slice(0, 80),
          modelId: cap?.baseModel,
        };
        appendTask(failedTask);
        dispatchTaskAlert(failedTask);
        setChatHistory((prev) => ({
          ...prev,
          [activeChat.id]: [...(prev[activeChat.id] || []), { role: 'assistant', content: `消息已被安全规则拦截：${guard.blockReason}` }],
        }));
        return;
      }

      const mountedKbs = db.knowledgeBases.filter((kb) => (activeChat.knowledgeBaseIds || []).includes(kb.id));
      const matched = mountedKbs.flatMap((kb) =>
        kb.docs
          .filter((d) => `${d.title} ${d.content}`.toLowerCase().includes(text.toLowerCase().slice(0, 3)))
          .map((d) => ({ title: `${kb.name} / ${d.title}`, content: d.content }))
      );

      const res = await executeAppDryRun(runtimeMode, {
        appType: 'chat',
        appId: activeChat.id,
        appName: activeChat.name,
        capabilityId: activeChat.capabilityId,
        modelId: cap?.baseModel,
        businessLine: biz.name,
        userInput: guard.sanitizedText,
        systemPrompt: activeChat.systemPrompt,
        ragSnippets: matched.map((m) => `${m.title}: ${m.content}`),
        demoDb: db,
      });
      appendTask(res.task);
      upsertChatApp({ ...activeChat, conversations: activeChat.conversations + 1 });

      setChatHistory((prev) => ({
        ...prev,
        [activeChat.id]: [
          ...(prev[activeChat.id] || []),
          {
            role: 'assistant',
            content: res.output,
            rag: matched.length > 0 ? matched.map((m) => m.title) : undefined,
            fallbackReason: res.isFallbackMock ? res.fallbackReason : undefined,
          },
        ],
      }));
    } catch (err) {
      if (err instanceof ProductionInvokeError) {
        if (err.task) appendTask(err.task);
        setChatHistory((prev) => ({
          ...prev,
          [activeChat.id]: [
            ...(prev[activeChat.id] || []),
            { role: 'assistant', content: '', errorState: { message: err.message, taskId: err.taskId, errorCode: err.errorCode } },
          ],
        }));
        toast.error(err.taskId ? `对话调用失败（任务 ID: ${err.taskId}）` : err.message);
      } else {
        const msg = err instanceof Error ? err.message : '对话调用失败';
        setChatHistory((prev) => ({
          ...prev,
          [activeChat.id]: [...(prev[activeChat.id] || []), { role: 'assistant', content: '', errorState: { message: msg } }],
        }));
        toast.error(msg);
      }
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 固定业务端顶栏 */}
      <div className="bg-white border border-[#E5E7EB] rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[#E5E7EB] rounded-lg text-[#4B5563] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回业务管理
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#111827]">{biz.name} · 业务工作台</h2>
              <span className="px-2 py-0.5 text-[11px] rounded bg-[#EFF6FF] text-[#2563EB]">
                已开放 {authorizedApps.length} 个应用
              </span>
            </div>
            <div className="text-[11px] text-[#6B7280]">负责人：{biz.manager} · 仅展示当前业务线已授权的应用界面</div>
          </div>
        </div>
      </div>

      {/* 固定左右布局：左侧应用入口 + 右侧固定交互区 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <aside className="lg:col-span-3 bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#F3F4F6] text-xs font-semibold text-[#374151]">已开通应用</div>
          <div className="p-2 space-y-1">
            {authorizedApps.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6B7280]">该业务线暂未开通任何应用</div>
            ) : (
              authorizedApps.map((item) => {
                const active = activeItem?.id === item.id;
                const Icon = TYPE_ICON[item.type];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setMainInput('');
                      setResultText('');
                      setBlockedReason('');
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                      active ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#374151] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <img src={item.iconUrl} alt={item.name} className="w-8 h-8 rounded-lg object-cover border border-[#E5E7EB] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate">{item.name}</div>
                      <div className="text-[11px] text-[#6B7280] flex items-center gap-1 mt-0.5">
                        <Icon className="w-3 h-3" />
                        <span>{TYPE_LABEL[item.type]}</span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <section className="lg:col-span-9 bg-white border border-[#E5E7EB] rounded-xl overflow-hidden min-h-[540px] flex flex-col">
          {!activeItem ? (
            <div className="flex-1 flex items-center justify-center text-xs text-[#6B7280]">请选择左侧已开通的应用开始使用</div>
          ) : activeItem.type === 'chat' && activeChat ? (
            <>
              <div className="px-5 py-3.5 border-b border-[#E5E7EB] bg-[#F8FAFC] flex items-center gap-3">
                <img src={activeItem.iconUrl} alt={activeItem.name} className="w-9 h-9 rounded-lg border border-[#E5E7EB]" />
                <div>
                  <div className="text-sm font-semibold text-[#111827]">{activeItem.name}</div>
                  <div className="text-xs text-[#6B7280]">{activeItem.desc}</div>
                </div>
              </div>
              <div className="flex-1 p-5 overflow-y-auto space-y-3 bg-[#F9FAFB] text-xs min-h-[380px]">
                {(chatHistory[activeChat.id] || [{ role: 'assistant' as const, content: `欢迎使用「${activeChat.name}」，请直接输入问题。` }]).map(
                  (msg, idx) => (
                    <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                      {msg.errorState ? (
                        <div className="max-w-[85%] w-full">
                          <ModelInvokeErrorCard error={msg.errorState} compact />
                        </div>
                      ) : (
                        <div
                          className={`max-w-[80%] rounded-xl px-4 py-2.5 whitespace-pre-wrap leading-relaxed ${
                            msg.role === 'user'
                              ? 'bg-[#2563EB] text-white'
                              : 'bg-white border border-[#E5E7EB] text-[#111827]'
                          }`}
                        >
                          {msg.rag && msg.rag.length > 0 && (
                            <div className="mb-1.5 pb-1 border-b border-[#F3F4F6] text-[10px] text-[#059669]">
                              知识库引用：{msg.rag.join('、')}
                            </div>
                          )}
                          {msg.fallbackReason && (
                            <div className="mb-2">
                              <DemoFallbackNotice reason={msg.fallbackReason} />
                            </div>
                          )}
                          {msg.content}
                        </div>
                      )}
                    </div>
                  )
                )}
              </div>
              <form onSubmit={handleSendChat} className="p-3.5 border-t border-[#E5E7EB] bg-white flex items-center gap-2">
                <input
                  value={mainInput}
                  onChange={(e) => setMainInput(e.target.value)}
                  placeholder="输入消息..."
                  className="flex-1 px-3 py-2 text-xs border border-[#D1D5DB] rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
                <button
                  type="submit"
                  disabled={running}
                  className="px-4 py-2 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  发送
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex flex-col">
              <div className="px-5 py-4 border-b border-[#E5E7EB] bg-[#F8FAFC] flex items-center gap-3">
                <img src={activeItem.iconUrl} alt={activeItem.name} className="w-9 h-9 rounded-lg border border-[#E5E7EB]" />
                <div>
                  <div className="text-sm font-semibold text-[#111827]">{activeItem.name}</div>
                  <div className="text-xs text-[#6B7280]">{activeItem.desc}</div>
                </div>
              </div>

              <form onSubmit={handleRunStandardApp} className="p-5 space-y-4 text-xs flex-1">
                {/* 渲染简单应用的自定义输入字段 */}
                {activeSimple?.config?.inputFields && activeSimple.config.inputFields.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {activeSimple.config.inputFields.map((f) => (
                      <div key={f.id}>
                        <label className="block font-medium text-[#374151] mb-1">
                          {f.label} {f.required && <span className="text-[#DC2626]">*</span>}
                        </label>
                        {f.type === 'select' ? (
                          <GlassSelect
                            value={customFields[f.key] ?? f.defaultValue ?? ''}
                            onChange={(e) => setCustomFields((p) => ({ ...p, [f.key]: e.target.value }))}
                            className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg bg-white"
                          >
                            {(f.options || []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </GlassSelect>
                        ) : (
                          <input
                            type={f.type === 'number' ? 'number' : 'text'}
                            value={customFields[f.key] ?? f.defaultValue ?? ''}
                            placeholder={f.placeholder}
                            onChange={(e) => setCustomFields((p) => ({ ...p, [f.key]: e.target.value }))}
                            className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* 渲染业务线配置字段 */}
                {biz.enableFields && biz.businessFields.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {biz.businessFields.map((bf) => (
                      <div key={bf.id}>
                        <label className="block font-medium text-[#374151] mb-1">
                          {bf.meaning} <span className="font-mono text-[#9CA3AF]">({bf.field})</span>
                        </label>
                        <input
                          value={bizFieldValues[bf.field] || ''}
                          onChange={(e) => setBizFieldValues((p) => ({ ...p, [bf.field]: e.target.value }))}
                          placeholder={`输入 ${bf.meaning}`}
                          className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* 管道流阶段概览 */}
                {activePipeline && (
                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-[#475569]">执行流程：</span>
                    {activePipeline.stages.map((s, idx) => (
                      <React.Fragment key={s.id}>
                        {idx > 0 && <span className="text-[#94A3B8]">→</span>}
                        <span className="px-2 py-0.5 rounded bg-white border border-[#E2E8F0] text-[11px] text-[#334155]">
                          {s.name}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                )}

                <div>
                  <label className="block font-medium text-[#374151] mb-1">业务输入内容 *</label>
                  <textarea
                    rows={4}
                    value={mainInput}
                    onChange={(e) => setMainInput(e.target.value)}
                    placeholder="输入本次需要处理的业务内容..."
                    className="w-full px-3 py-2 border border-[#D1D5DB] rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <div>
                  <button
                    type="submit"
                    disabled={running}
                    className="px-5 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-medium rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {running ? '执行中...' : '开始执行'}
                  </button>
                </div>

                {blockedReason && (
                  <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] p-3.5 text-[#B91C1C] flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{blockedReason}</span>
                  </div>
                )}

                {invokeError && <ModelInvokeErrorCard error={invokeError} />}

                {resultFallbackReason && <DemoFallbackNotice reason={resultFallbackReason} />}

                {resultText && (
                  <div className="rounded-lg bg-[#F9FAFB] border border-[#E5E7EB] p-4 space-y-2">
                    <div className="flex items-center gap-1.5 text-[#059669] font-medium">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>执行结果</span>
                    </div>
                    <div className="text-[#111827] whitespace-pre-wrap leading-relaxed">{resultText}</div>
                    {resultMediaUrl && <MediaPreviewBlock mediaUrl={resultMediaUrl} />}
                  </div>
                )}
              </form>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
