import { Settings, Trash2, Copy, Sparkles, AppWindow as AppIcon } from 'lucide-react';
import { Node } from '@xyflow/react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { PLATFORM_AI_CAPABILITIES, PLATFORM_APPS, PLATFORM_PRESETS } from '../../data/platform';
import { GlassSelect } from '../obsidian/GlassSelect';

interface PlatformNodeConfigPanelProps {
  selectedNode: Node | null;
  onNodeUpdate?: (nodeId: string, data: any) => void;
  onNodeDelete?: (nodeId: string) => void;
  onNodeDuplicate?: (nodeId: string) => void;
}

export function PlatformNodeConfigPanel({
  selectedNode,
  onNodeUpdate,
  onNodeDelete,
  onNodeDuplicate,
}: PlatformNodeConfigPanelProps) {
  if (!selectedNode) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-[#0a0a0a] p-4">
        <Settings className="w-12 h-12 text-white/20 mb-3" />
        <p className="text-sm text-white/60 text-center">选择一个节点以查看和编辑配置</p>
      </div>
    );
  }

  const nodeData: any = selectedNode.data || {};
  const category = nodeData.category || 'unknown';

  const update = (patch: any) => {
    onNodeUpdate?.(selectedNode.id, { ...nodeData, ...patch });
  };

  const capability = nodeData.capabilityId
    ? PLATFORM_AI_CAPABILITIES.find((c) => c.id === nodeData.capabilityId)
    : null;
  const app = nodeData.appId ? PLATFORM_APPS.find((a) => a.id === nodeData.appId) : null;

  return (
    <div className="flex flex-col h-full bg-[#0a0a0a]">
      <div className="p-4 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 mb-1">
          <Settings className="w-4 h-4 text-white/60" />
          <h2 className="text-sm font-medium text-white">节点配置</h2>
        </div>
        <p className="text-xs text-white/40 font-mono">{selectedNode.id}</p>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* 节点名称 */}
        <div>
          <label className="block text-xs text-white/60 mb-2">节点名称</label>
          <Input
            value={nodeData.label || ''}
            onChange={(e) => update({ label: e.target.value })}
            placeholder="输入节点名称"
          />
        </div>

        {/* 节点类型信息条 */}
        <div className="p-3 bg-white/[0.04] border border-white/[0.08] rounded-lg">
          <p className="text-xs text-white/40 mb-1">节点类型</p>
          <p className="text-sm text-white">{nodeData.nodeType || '未知'}</p>
        </div>

        {/* 平台 AI 能力节点配置 */}
        {category === 'platform-ai' && capability && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-medium text-white">平台 AI 能力</h3>
              <span className="text-[10px] bg-blue-500/20 text-blue-300 border border-blue-500/30 rounded px-1.5 py-0.5 font-medium">平台</span>
            </div>

            <div className="p-3 bg-blue-500/10 border border-blue-500/30 rounded-lg space-y-2">
              <div>
                <p className="text-xs text-blue-300">能力 ID</p>
                <p className="text-sm font-mono text-white">{capability.id}</p>
              </div>
              <div>
                <p className="text-xs text-blue-300">供应商</p>
                <p className="text-sm text-white">{capability.provider}</p>
              </div>
              <div>
                <p className="text-xs text-blue-300">类型</p>
                <p className="text-sm text-white">{capability.type.toUpperCase()}</p>
              </div>
            </div>

            <div>
              <label className="block text-xs text-white/60 mb-2">切换 AI 能力</label>
              <GlassSelect
                value={nodeData.capabilityId}
                onChange={(e) => update({ capabilityId: e.target.value })}
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {PLATFORM_AI_CAPABILITIES.map((c) => (
                  <option key={c.id} value={c.id} className="bg-[#0a0a0a]">
                    {c.id} — {c.name}
                  </option>
                ))}
              </GlassSelect>
            </div>

            <div>
              <label className="block text-xs text-white/60 mb-2">引入提示词预设</label>
              <GlassSelect
                value={nodeData.presetId || ''}
                onChange={(e) => update({ presetId: e.target.value })}
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="" className="bg-[#0a0a0a]">不使用预设</option>
                {PLATFORM_PRESETS.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#0a0a0a]">{p.name}</option>
                ))}
              </GlassSelect>
            </div>

            <div>
              <label className="block text-xs text-white/60 mb-2">Prompt 模板</label>
              <textarea
                rows={5}
                value={nodeData.promptTemplate || ''}
                onChange={(e) => update({ promptTemplate: e.target.value })}
                placeholder="支持 {{user_input}} / {{previous_step}} 等变量"
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
              />
            </div>

            {capability.type === 'text' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-white/60 mb-2">温度</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={2}
                    value={nodeData.temperature ?? 0.7}
                    onChange={(e) => update({ temperature: parseFloat(e.target.value) })}
                    className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-white/60 mb-2">最大 Token</label>
                  <input
                    type="number"
                    value={nodeData.maxTokens ?? 2000}
                    onChange={(e) => update({ maxTokens: parseInt(e.target.value, 10) })}
                    className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* 平台应用调用节点配置 */}
        {category === 'platform-app' && app && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <AppIcon className="w-4 h-4 text-indigo-400" />
              <h3 className="text-sm font-medium text-white">调用平台应用</h3>
              <span className="text-[10px] bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded px-1.5 py-0.5 font-medium">平台</span>
            </div>

            <div className="p-3 bg-indigo-500/10 border border-indigo-500/30 rounded-lg space-y-2">
              <div>
                <p className="text-xs text-indigo-300">应用 ID</p>
                <p className="text-sm font-mono text-white">{app.id}</p>
              </div>
              <div>
                <p className="text-xs text-indigo-300">应用名称</p>
                <p className="text-sm text-white">{app.name}</p>
              </div>
              <div>
                <p className="text-xs text-indigo-300">关联能力</p>
                <p className="text-sm font-mono text-white">{app.capability}</p>
              </div>
            </div>

            <div>
              <label className="block text-xs text-white/60 mb-2">切换调用应用</label>
              <GlassSelect
                value={nodeData.appId}
                onChange={(e) => update({ appId: e.target.value })}
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {PLATFORM_APPS.map((a) => (
                  <option key={a.id} value={a.id} className="bg-[#0a0a0a]">
                    {a.id} — {a.name}
                  </option>
                ))}
              </GlassSelect>
            </div>

            <div>
              <label className="block text-xs text-white/60 mb-2">输入参数映射 (JSON)</label>
              <textarea
                rows={5}
                value={nodeData.inputMapping || '{\n  "user_input": "{{previous_step.output}}"\n}'}
                onChange={(e) => update({ inputMapping: e.target.value })}
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
              />
            </div>

            <div className="flex items-center justify-between p-3 bg-white/[0.04] border border-white/[0.08] rounded-lg">
              <div>
                <p className="text-sm text-white">同步等待返回</p>
                <p className="text-xs text-white/40">关闭则异步触发，不等返回值</p>
              </div>
              <button
                onClick={() => update({ syncWait: !(nodeData.syncWait ?? true) })}
                className={`relative inline-flex h-5 w-9 rounded-full transition-colors ${
                  (nodeData.syncWait ?? true) ? 'bg-blue-600' : 'bg-white/20'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 mt-[3px] rounded-full bg-white transition-transform ${
                    (nodeData.syncWait ?? true) ? 'translate-x-[18px]' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        )}

        {/* 触发器配置 */}
        {category === 'trigger' && (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-white">触发器配置</h3>
            {nodeData.nodeType === '定时触发' && (
              <div>
                <label className="block text-xs text-white/60 mb-2">Cron 表达式</label>
                <Input
                  value={nodeData.cron || ''}
                  onChange={(e) => update({ cron: e.target.value })}
                  placeholder="0 9 * * 1-5  (工作日 9 点)"
                />
              </div>
            )}
            {nodeData.nodeType === 'Webhook 触发' && (
              <div className="p-3 bg-white/[0.04] border border-white/[0.08] rounded-lg">
                <p className="text-xs text-white/60 mb-1">Webhook URL</p>
                <p className="text-xs font-mono text-blue-300 break-all">
                  https://api.aibase.local/webhook/{selectedNode.id}
                </p>
              </div>
            )}
            {nodeData.nodeType === '手动触发' && (
              <p className="text-xs text-white/40">手动触发无需额外配置，用户在画布顶部点"运行"即触发。</p>
            )}
          </div>
        )}

        {/* 通用 AI 节点（非平台）保持原有简单配置 */}
        {category === 'ai' && (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-white">AI 配置</h3>
            <p className="text-xs text-yellow-400/70">
              ⚠️ 当前是通用 AI 节点。建议从左侧"平台 AI 能力"分类拖入节点，可直接关联 AIbase 已开通的能力。
            </p>
            <div>
              <label className="block text-xs text-white/60 mb-2">Prompt 模板</label>
              <textarea
                rows={5}
                value={nodeData.promptTemplate || ''}
                onChange={(e) => update({ promptTemplate: e.target.value })}
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
              />
            </div>
          </div>
        )}

        {/* 工具配置 */}
        {category === 'tool' && (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-white">工具配置</h3>
            <div>
              <label className="block text-xs text-white/60 mb-2">参数 (JSON)</label>
              <textarea
                rows={5}
                value={nodeData.toolParams || ''}
                onChange={(e) => update({ toolParams: e.target.value })}
                placeholder='{"path": "./src/index.ts"}'
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
              />
            </div>
          </div>
        )}

        {/* 逻辑节点 */}
        {category === 'logic' && (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-white">逻辑配置</h3>
            <div>
              <label className="block text-xs text-white/60 mb-2">表达式</label>
              <textarea
                rows={4}
                value={nodeData.expression || ''}
                onChange={(e) => update({ expression: e.target.value })}
                placeholder='{{previous_step.output.length}} > 0'
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
              />
            </div>
          </div>
        )}

        {/* 数据处理 */}
        {category === 'data' && (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-white">数据处理</h3>
            <div>
              <label className="block text-xs text-white/60 mb-2">脚本 (JS)</label>
              <textarea
                rows={6}
                value={nodeData.script || ''}
                onChange={(e) => update({ script: e.target.value })}
                placeholder={'return { ...input, processed: true };'}
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
              />
            </div>
          </div>
        )}
      </div>

      {/* 操作 */}
      <div className="p-4 border-t border-white/[0.08] space-y-2">
        <Button
          variant="secondary"
          onClick={() => onNodeDuplicate?.(selectedNode.id)}
          className="w-full flex items-center justify-center gap-2"
        >
          <Copy className="w-4 h-4" />
          复制节点
        </Button>
        <Button
          variant="danger"
          onClick={() => onNodeDelete?.(selectedNode.id)}
          className="w-full flex items-center justify-center gap-2"
        >
          <Trash2 className="w-4 h-4" />
          删除节点
        </Button>
      </div>
    </div>
  );
}
