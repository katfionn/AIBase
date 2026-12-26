import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  Rocket,
  Play,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import type { PipelineApp, PipelineStage, CapabilityCategory } from '../types/platform';
import { formatDateTime } from '../utils/formatDate';
import { getCapabilityParamGovernanceState } from '../utils/modelGovernance';
import { GlassSelect } from '../components/obsidian/GlassSelect';

interface PipelineEditorViewProps {
  pipeline: PipelineApp;
  onClose: () => void;
}

const VALID_KEY_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export function PipelineEditorView({ pipeline, onClose }: PipelineEditorViewProps) {
  const { db, upsertPipelineApp, setAppAuthorizedBizLines, appendTask } = usePlatform();

  const syncedInitialBizIds = useMemo(
    () => db.businessLines.filter((b) => b.appIds.includes(pipeline.id)).map((b) => b.id),
    [db.businessLines, pipeline.id]
  );

  const [name, setName] = useState(pipeline.name);
  const [desc, setDesc] = useState(pipeline.desc);
  const [status, setStatus] = useState(pipeline.status);
  const [stages, setStages] = useState<PipelineStage[]>(pipeline.stages);
  const [authorizedBizLines, setAuthorizedBizLines] = useState<string[]>(
    syncedInitialBizIds.length > 0 ? syncedInitialBizIds : pipeline.authorizedBizLines
  );

  const [testInput, setTestInput] = useState('新款轻量级防风夹克，主打防泼水与城市通勤美学');
  const [runningIdx, setRunningIdx] = useState<number | null>(null);
  const [stageRunDetails, setStageRunDetails] = useState<
    Record<string, { renderedPrompt: string; output: string }>
  >({});

  // 实时校验每个阶段的 outputKey 合法性、唯一性以及是否存在非法前向变量引用
  const stageErrors = useMemo(() => {
    const errMap: Record<string, string[]> = {};
    const keyCounts = new Map<string, number>();
    for (const s of stages) {
      const k = s.outputKey.trim();
      if (k) keyCounts.set(k, (keyCounts.get(k) || 0) + 1);
    }

    const upstreamKeys = new Set<string>();
    for (const s of stages) {
      const errs: string[] = [];
      const key = s.outputKey.trim();
      if (!s.capabilityId) {
        errs.push('尚未绑定 AI 能力');
      }
      if (!key) {
        errs.push('请填写输出变量名 (outputKey)');
      } else if (!VALID_KEY_RE.test(key)) {
        errs.push('outputKey 仅支持字母、数字与下划线，且不能以数字开头');
      } else if ((keyCounts.get(key) || 0) > 1) {
        errs.push(`outputKey「${key}」与其他阶段重复`);
      }

      // 检查 {{stage.<ref>}} 是否引用了未定义或下游阶段的变量
      const refs = Array.from(s.promptTemplate.matchAll(/\{\{stage\.([a-zA-Z0-9_]+)\}\}/g)).map((m) => m[1]);
      for (const refKey of refs) {
        if (!upstreamKeys.has(refKey)) {
          errs.push(`模板引用了不可用的上游变量 {{stage.${refKey}}}（请确认该变量已在上游阶段产出）`);
        }
      }

      if (errs.length > 0) errMap[s.id] = errs;
      if (key) upstreamKeys.add(key);
    }
    return errMap;
  }, [stages]);

  const hasAnyError = Object.keys(stageErrors).length > 0;

  const addStage = () => {
    const firstCap = db.capabilities[0];
    const index = stages.length + 1;
    const prevStage = stages[stages.length - 1];
    let candidateKey = `stage_${index}_out`;
    let suffix = index;
    while (stages.some((s) => s.outputKey === candidateKey)) {
      suffix += 1;
      candidateKey = `stage_${suffix}_out`;
    }
    const newStage: PipelineStage = {
      id: `stg_${Date.now().toString().slice(-5)}`,
      name: `阶段 ${index} · 处理步骤`,
      capabilityId: firstCap?.id || '',
      presetId: '',
      promptTemplate: prevStage ? `{{stage.${prevStage.outputKey}}}` : '{{user_input}}',
      outputKey: candidateKey,
      enableTranslation: false,
      params: { temperature: 0.6, max_tokens: 1024 },
    };
    setStages((s) => [...s, newStage]);
  };

  const moveStage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= stages.length) return;
    const copy = [...stages];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setStages(copy);
  };

  const updateStage = (id: string, patch: Partial<PipelineStage>) => {
    setStages((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const removeStage = (id: string) => {
    if (stages.length <= 1) {
      toast.error('管道流至少需保留 1 个执行阶段');
      return;
    }
    setStages((prev) => prev.filter((s) => s.id !== id));
  };

  const handleSave = (nextStatus?: 'published' | 'unpublished') => {
    if (!name.trim()) {
      toast.error('请填写管道流应用名称');
      return;
    }
    if (hasAnyError) {
      const firstErr = Object.values(stageErrors)[0]?.[0] || '阶段配置存在校验错误';
      toast.error('无法保存，请先修正阶段配置', { description: firstErr });
      return;
    }
    const targetStatus = nextStatus ?? status;
    upsertPipelineApp({
      ...pipeline,
      name: name.trim(),
      desc: desc.trim(),
      status: targetStatus,
      stages,
      authorizedBizLines,
    });
    setAppAuthorizedBizLines(pipeline.id, 'pipeline', authorizedBizLines);
    setStatus(targetStatus);
    toast.success(
      nextStatus === 'published'
        ? '管道流应用已保存并上架（业务线授权已同步）'
        : nextStatus === 'unpublished'
          ? '管道流应用已下架'
          : '管道流配置已保存（业务线授权已同步）'
    );
  };

  const handleRunPipeline = async () => {
    if (!testInput.trim()) {
      toast.error('请输入管道流起始测试内容');
      return;
    }
    if (hasAnyError) {
      const firstErr = Object.values(stageErrors)[0]?.[0] || '请先修正阶段变量引用或能力配置';
      toast.error('管道流校验未通过，无法试运行', { description: firstErr });
      return;
    }
    setStageRunDetails({});
    let totalMs = 0;
    const runDetails: Record<string, { renderedPrompt: string; output: string }> = {};
    const stageOutputValues: Record<string, string> = {};

    for (let i = 0; i < stages.length; i += 1) {
      const stg = stages[i];
      setRunningIdx(i);
      const ms = 360 + Math.floor(Math.random() * 420);
      await new Promise((r) => setTimeout(r, ms));
      totalMs += ms;

      const cap = db.capabilities.find((c) => c.id === stg.capabilityId);
      const preset = db.presets.find((p) => p.id === stg.presetId);
      const cat = cap?.category || 'text';

      // 真实执行模板变量插值：{{user_input}} + 上游 {{stage.<key>}}
      let resolved = stg.promptTemplate.replace(/\{\{user_input\}\}/g, testInput.trim());
      resolved = resolved.replace(/\{\{stage\.([a-zA-Z0-9_]+)\}\}/g, (_, k) => stageOutputValues[k] || '');
      if (preset && cat !== 'text') {
        resolved = `${preset.content.trim()} ${resolved}`.trim();
      }
      const previewSummary = resolved.slice(0, 72) + (resolved.length > 72 ? '...' : '');

      let resultText = '';
      if (cat === 'img') {
        resultText = `[生图产物 ${stg.params?.size || '1024x1024'}] 基于「${previewSummary}」生成主图 -> https://cdn.aibase.example/pipe/${stg.id}.png`;
      } else if (cat === 'audio') {
        resultText = `[配音产物 ${stg.params?.voice || 'nova'}] 已合成为音频文件 -> https://cdn.aibase.example/pipe/${stg.id}.mp3`;
      } else if (cat === 'video') {
        resultText = `[视频产物 ${stg.params?.duration || 5}s] 已渲染分镜样片 -> https://cdn.aibase.example/pipe/${stg.id}.mp4`;
      } else {
        resultText = `[${stg.capabilityId} 输出] 已针对「${previewSummary}」完成结构化改写（输出键：${stg.outputKey}）`;
      }

      stageOutputValues[stg.outputKey.trim()] = resultText;
      runDetails[stg.id] = {
        renderedPrompt: preset && cat === 'text' ? `[System] ${preset.name}\n${resolved}` : resolved,
        output: resultText,
      };
      setStageRunDetails({ ...runDetails });
    }

    setRunningIdx(null);
    const nowStr = formatDateTime();
    upsertPipelineApp({
      ...pipeline,
      name: name.trim(),
      desc: desc.trim(),
      status,
      stages,
      authorizedBizLines,
      runs: pipeline.runs + 1,
    });
    appendTask({
      id: `TSK-${Date.now().toString().slice(-8)}`,
      createTime: nowStr,
      appType: 'pipeline',
      appId: pipeline.id,
      appName: name.trim(),
      businessLine: '平台调试',
      status: 'completed',
      errorCode: null,
      durationMs: totalMs,
      inputSummary: testInput.slice(0, 80),
      outputSummary: `完成 ${stages.length} 阶段线性管道流执行，总耗时 ${totalMs}ms`,
    });
    toast.success(`运行完成（共 ${stages.length} 阶段，耗时 ${totalMs}ms）`);
  };

  return (
    <div className="space-y-4">
      {/* 顶部工具栏 */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#4B5563] border border-[#D1D5DB] rounded hover:bg-[#F9FAFB] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回列表
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#111827]">{name}</h2>
              <span
                className={`px-1.5 py-0.5 text-[11px] rounded ${
                  status === 'published' ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#F3F4F6] text-[#6B7280]'
                }`}
              >
                {status === 'published' ? '已上架' : '未上架'}
              </span>
            </div>
            <p className="text-[11px] text-[#6B7280]">按顺序执行各阶段，上一阶段输出自动传递至下一阶段。</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleSave()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white border border-[#D1D5DB] text-[#374151] rounded hover:bg-[#F9FAFB] cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            保存配置
          </button>
          <button
            type="button"
            onClick={() => handleSave(status === 'published' ? 'unpublished' : 'published')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#2563EB] text-white rounded hover:bg-[#1D4ED8] cursor-pointer"
          >
            <Rocket className="w-3.5 h-3.5" />
            {status === 'published' ? '保存并下架' : '保存并上架'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 左侧主阶段流编排 */}
        <div className="lg:col-span-8 space-y-4">
          {/* 基础信息 */}
          <div className="bg-white border border-[#E5E7EB] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[#4B5563] font-medium mb-1">管道流名称</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-[#4B5563] font-medium mb-1">场景说明</label>
              <input
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          {/* 阶段流水线预览条 */}
          <div className="bg-white border border-[#E5E7EB] rounded-lg p-3.5 flex items-center gap-2 overflow-x-auto text-xs">
            <span className="px-2.5 py-1 rounded bg-[#EFF6FF] text-[#1D4ED8] font-medium shrink-0">用户输入</span>
            {stages.map((s, idx) => {
              const hasErr = Boolean(stageErrors[s.id]?.length);
              return (
                <React.Fragment key={s.id}>
                  <ArrowRight className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" />
                  <span
                    className={`px-2.5 py-1 rounded border shrink-0 ${
                      hasErr
                        ? 'bg-red-50 border-red-300 text-red-700 font-medium'
                        : runningIdx === idx
                          ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8] font-medium'
                          : stageRunDetails[s.id]
                            ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                            : 'bg-[#F9FAFB] border-[#E5E7EB] text-[#374151]'
                    }`}
                  >
                    {idx + 1}. {s.name}
                  </span>
                </React.Fragment>
              );
            })}
          </div>

          {/* 各阶段配置卡片 */}
          <div className="space-y-3">
            {stages.map((stage, idx) => {
              const cap = db.capabilities.find((c) => c.id === stage.capabilityId);
              const cat: CapabilityCategory = cap?.category || 'text';
              const enabledSet = new Set(cap?.enabledParams || []);
              const prevStages = stages.slice(0, idx);
              const errs = stageErrors[stage.id] || [];
              const detail = stageRunDetails[stage.id];

              return (
                <div
                  key={stage.id}
                  className={`bg-white border rounded-lg p-4 space-y-3 text-xs ${
                    errs.length > 0 ? 'border-red-300' : 'border-[#E5E7EB]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#F3F4F6]">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span className="w-5 h-5 rounded bg-[#2563EB] text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <input
                        value={stage.name}
                        onChange={(e) => updateStage(stage.id, { name: e.target.value })}
                        className="font-semibold text-[#111827] bg-transparent border-b border-transparent focus:border-[#2563EB] focus:outline-none flex-1 min-w-0"
                      />
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveStage(idx, -1)}
                        className="p-1 text-[#6B7280] hover:text-[#111827] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === stages.length - 1}
                        onClick={() => moveStage(idx, 1)}
                        className="p-1 text-[#6B7280] hover:text-[#111827] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeStage(stage.id)}
                        className="p-1 text-[#DC2626] hover:bg-[#FEF2F2] rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {errs.length > 0 && (
                    <div className="p-2.5 rounded bg-red-50 border border-red-200 text-red-700 space-y-0.5">
                      {errs.map((msg, i) => (
                        <div key={i} className="flex items-start gap-1.5 text-[11px]">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{msg}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[#4B5563] mb-1">复用简单应用（可选）</label>
                      <GlassSelect
                        value={stage.sourceSimpleAppId || ''}
                        onChange={(e) => {
                          const appId = e.target.value;
                          if (!appId) {
                            updateStage(stage.id, { sourceSimpleAppId: undefined });
                            return;
                          }
                          const simpleApp = db.simpleApps.find((a) => a.id === appId);
                          if (!simpleApp?.config) return;
                          updateStage(stage.id, {
                            sourceSimpleAppId: appId,
                            name: simpleApp.name,
                            capabilityId: simpleApp.config.capabilityId,
                            presetId: simpleApp.config.promptPresetId || '',
                            promptTemplate:
                              simpleApp.config.promptTemplate ||
                              (idx > 0 ? `{{stage.${stages[idx - 1].outputKey}}}` : '{{user_input}}'),
                            params: {
                              temperature: simpleApp.config.temperature,
                              max_tokens: simpleApp.config.maxTokens,
                              size: simpleApp.config.imageSize,
                              voice: simpleApp.config.voice,
                              duration: simpleApp.config.videoDuration,
                            },
                          });
                        }}
                        className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded bg-white"
                      >
                        <option value="">自定义配置</option>
                        {db.simpleApps
                          .filter((a) => Boolean(a.config?.capabilityId))
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                      </GlassSelect>
                    </div>
                    <div>
                      <label className="block text-[#4B5563] mb-1">绑定 AI 能力</label>
                      <GlassSelect
                        value={stage.capabilityId}
                        onChange={(e) =>
                          updateStage(stage.id, { capabilityId: e.target.value, sourceSimpleAppId: undefined })
                        }
                        className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded bg-white"
                      >
                        <option value="">选择能力</option>
                        {db.capabilities.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.id} · {c.name}
                          </option>
                        ))}
                      </GlassSelect>
                    </div>
                    <div>
                      <label className="block text-[#4B5563] mb-1">提示词预设</label>
                      <GlassSelect
                        value={stage.presetId}
                        onChange={(e) => updateStage(stage.id, { presetId: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded bg-white"
                      >
                        <option value="">不使用预设</option>
                        {db.presets
                          .filter((p) => p.category === 'general' || p.category === cat)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </GlassSelect>
                    </div>
                    <div>
                      <label className="block text-[#4B5563] mb-1">输出变量名 (outputKey)</label>
                      <input
                        value={stage.outputKey}
                        onChange={(e) => updateStage(stage.id, { outputKey: e.target.value.replace(/\s+/g, '_') })}
                        className="w-full px-2.5 py-1.5 font-mono border border-[#D1D5DB] rounded"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[#4B5563]">输入指令模板</label>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateStage(stage.id, {
                              promptTemplate: `${stage.promptTemplate} {{user_input}}`.trim(),
                            })
                          }
                          className="px-1.5 py-0.5 text-[10px] font-mono bg-[#F3F4F6] hover:bg-[#EFF6FF] hover:text-[#2563EB] rounded cursor-pointer"
                        >
                          + {'{{user_input}}'}
                        </button>
                        {prevStages.map((ps) => (
                          <button
                            key={ps.id}
                            type="button"
                            onClick={() =>
                              updateStage(stage.id, {
                                promptTemplate: `${stage.promptTemplate} {{stage.${ps.outputKey}}}`.trim(),
                              })
                            }
                            className="px-1.5 py-0.5 text-[10px] font-mono bg-[#EFF6FF] text-[#1D4ED8] rounded cursor-pointer"
                          >
                            + {`{{stage.${ps.outputKey}}}`}
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={stage.promptTemplate}
                      onChange={(e) => updateStage(stage.id, { promptTemplate: e.target.value })}
                      className="w-full px-2.5 py-1.5 font-mono text-[11px] border border-[#D1D5DB] rounded"
                    />
                  </div>

                  {/* 按模型治理与能力中心开放状态动态渲染 */}
                  <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-[#4B5563]">
                    {cat === 'text' && (() => {
                      const stageModel = cap?.baseModel ? db.models.find((m) => m.id === cap.baseModel) : undefined;
                      const tempGov = getCapabilityParamGovernanceState(stageModel, cap, 'temperature');
                      const maxGov = getCapabilityParamGovernanceState(stageModel, cap, 'max_tokens');
                      const showTemp = tempGov.status === 'locked' || (tempGov.status !== 'hidden' && enabledSet.has('temperature'));
                      const showMax = maxGov.status === 'locked' || (maxGov.status !== 'hidden' && enabledSet.has('max_tokens'));
                      return (
                        <>
                          {showTemp && (
                            <label className="flex items-center gap-1.5">
                              <span>温度</span>
                              {tempGov.status === 'locked' && <Lock className="w-3 h-3 text-amber-600" />}
                              <input
                                type="number"
                                step={0.1}
                                min={0}
                                max={2}
                                disabled={tempGov.status === 'locked'}
                                value={
                                  tempGov.status === 'locked'
                                    ? Number(tempGov.effectiveValue ?? stage.params?.temperature ?? 0.6)
                                    : (stage.params?.temperature ?? 0.6)
                                }
                                onChange={(e) =>
                                  updateStage(stage.id, {
                                    params: { ...stage.params, temperature: Number(e.target.value) },
                                  })
                                }
                                className="w-16 px-1.5 py-1 border border-[#D1D5DB] rounded tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                              />
                            </label>
                          )}
                          {showMax && (
                            <label className="flex items-center gap-1.5">
                              <span>最大 Tokens</span>
                              {maxGov.status === 'locked' && <Lock className="w-3 h-3 text-amber-600" />}
                              <input
                                type="number"
                                step={128}
                                disabled={maxGov.status === 'locked'}
                                value={
                                  maxGov.status === 'locked'
                                    ? Number(maxGov.effectiveValue ?? stage.params?.max_tokens ?? 1024)
                                    : (stage.params?.max_tokens ?? 1024)
                                }
                                onChange={(e) =>
                                  updateStage(stage.id, {
                                    params: { ...stage.params, max_tokens: Number(e.target.value) },
                                  })
                                }
                                className="w-20 px-1.5 py-1 border border-[#D1D5DB] rounded tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                              />
                            </label>
                          )}
                        </>
                      );
                    })()}
                    {cat === 'img' && enabledSet.has('size') && (
                      <label className="flex items-center gap-1.5">
                        尺寸
                        <GlassSelect
                          value={stage.params?.size || '1024x1024'}
                          onChange={(e) =>
                            updateStage(stage.id, { params: { ...stage.params, size: e.target.value } })
                          }
                          className="px-2 py-1 border border-[#D1D5DB] rounded bg-white"
                        >
                          <option value="1024x1024">1024×1024</option>
                          <option value="1024x1792">1024×1792</option>
                          <option value="1792x1024">1792×1024</option>
                        </GlassSelect>
                      </label>
                    )}
                    {cat === 'audio' && enabledSet.has('voice') && (
                      <label className="flex items-center gap-1.5">
                        音色
                        <GlassSelect
                          value={stage.params?.voice || 'nova'}
                          onChange={(e) =>
                            updateStage(stage.id, { params: { ...stage.params, voice: e.target.value } })
                          }
                          className="px-2 py-1 border border-[#D1D5DB] rounded bg-white"
                        >
                          {['alloy', 'echo', 'nova', 'shimmer', 'onyx'].map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </GlassSelect>
                      </label>
                    )}
                    {cat === 'video' && enabledSet.has('duration') && (
                      <label className="flex items-center gap-1.5">
                        时长
                        <GlassSelect
                          value={String(stage.params?.duration ?? 5)}
                          onChange={(e) =>
                            updateStage(stage.id, {
                              params: { ...stage.params, duration: Number(e.target.value) },
                            })
                          }
                          className="px-2 py-1 border border-[#D1D5DB] rounded bg-white"
                        >
                          <option value="5">5 秒</option>
                          <option value="10">10 秒</option>
                        </GlassSelect>
                      </label>
                    )}
                    {cap && (
                      <span className="text-[10px] text-[#9CA3AF] ml-auto">
                        参数受「AI 能力中心」({cap.enabledParams.length} 项已开放) 管控
                      </span>
                    )}
                  </div>

                  {detail && (
                    <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded p-2.5 text-[11px] text-[#065F46] space-y-1.5">
                      <div className="text-[10px] font-mono text-[#6ee7b7] bg-[#070b16]/72 border border-white/[0.10] rounded-lg px-2.5 py-1.5">
                        实际传入 Prompt：{detail.renderedPrompt}
                      </div>
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>{detail.output}</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={addStage}
              className="w-full py-2.5 border border-dashed border-[#D1D5DB] hover:border-[#2563EB] hover:text-[#2563EB] bg-white rounded-lg text-xs font-medium text-[#4B5563] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              新增下游处理阶段
            </button>
          </div>
        </div>

        {/* 右侧运行测试与业务线授权 */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-[#E5E7EB] rounded-lg p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-[#111827]">运行测试</h3>
            <div>
              <label className="block text-[#4B5563] mb-1">初始输入 (user_input)</label>
              <textarea
                rows={4}
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                className="w-full px-2.5 py-2 border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <button
              type="button"
              disabled={runningIdx !== null || hasAnyError}
              onClick={handleRunPipeline}
              className="w-full py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-medium rounded inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {runningIdx !== null ? `正在执行第 ${runningIdx + 1} 阶段...` : '执行管道测试'}
            </button>
            <p className="text-[11px] text-[#6B7280]">
              测试记录将自动写入任务列表。
            </p>
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-lg p-4 space-y-2.5 text-xs">
            <h3 className="text-sm font-semibold text-[#111827]">授权业务线</h3>
            {db.businessLines.map((biz) => {
              const checked = authorizedBizLines.includes(biz.id);
              return (
                <label key={biz.id} className="flex items-center justify-between py-1.5 cursor-pointer">
                  <span className="flex items-center gap-2 text-[#374151]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setAuthorizedBizLines((prev) =>
                          e.target.checked ? [...prev, biz.id] : prev.filter((id) => id !== biz.id)
                        )
                      }
                    />
                    {biz.name}
                  </span>
                  <span className="font-mono text-[11px] text-[#9CA3AF]">{biz.id}</span>
                </label>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
