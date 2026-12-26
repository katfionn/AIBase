import { useState } from 'react';
import {
  MessageSquare,
  Save,
  Play,
  Info,
  Brain,
  Sparkles,
  Wrench,
  Briefcase,
  Edit2,
  Check,
  X as XIcon,
  Plus,
  Server,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import { ChatAgentPage } from './ChatAgentPage';
import {
  PLATFORM_AI_CAPABILITIES,
  PLATFORM_PRESETS,
  PLATFORM_TOOLS,
  PLATFORM_BUSINESS_LINES,
  PLATFORM_MCP_SERVERS,
} from '../data/platform';
import { GlassSelect } from '../components/obsidian/GlassSelect';

export interface ChatAppMeta {
  id: string;
  name: string;
  desc?: string;
  status?: string;
}

interface ChatAppEditorProps {
  app: ChatAppMeta;
  onBack: () => void;
  onSave?: (status?: 'published' | 'unpublished') => void;
}

export function ChatAppEditor({ app, onBack, onSave }: ChatAppEditorProps) {
  const [appInfo, setAppInfo] = useState({
    name: app.name,
    desc: app.desc || '',
    iconUrl: '',
  });
  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState(appInfo.name);

  // AI 能力配置
  const [capabilityId, setCapabilityId] = useState('text/gpt-4o');
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(2000);

  // 提示词
  const [presetId, setPresetId] = useState('');
  const [systemPrompt, setSystemPrompt] = useState(
    '你是一个专业的 AI 助手，请尽力回答用户的问题，提供准确、详细的信息。'
  );

  // 技能/工具
  const [enabledTools, setEnabledTools] = useState<string[]>(['file_read', 'web_search']);

  // MCP 服务器
  const [enabledMCP, setEnabledMCP] = useState<string[]>([]);

  // 业务线授权
  const [authorizedBizLines, setAuthorizedBizLines] = useState<string[]>(['b_001']);

  // 预览测试模态
  const [showPreview, setShowPreview] = useState(false);

  const handleSave = (status?: 'published' | 'unpublished') => {
    toast.success(status === 'published' ? '已保存并上架' : status === 'unpublished' ? '已保存并下架' : '已保存');
    onSave?.(status);
  };

  const toggleTool = (id: string) =>
    setEnabledTools((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleMCP = (id: string) =>
    setEnabledMCP((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleBiz = (id: string) =>
    setAuthorizedBizLines((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const applyPreset = (id: string) => {
    setPresetId(id);
    const p = PLATFORM_PRESETS.find((x) => x.id === id);
    if (p) setSystemPrompt(p.content);
  };

  const currentCap = PLATFORM_AI_CAPABILITIES.find((c) => c.id === capabilityId);

  return (
    <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
      {/* 顶栏 */}
      <div className="h-14 px-4 border-b border-gray-200 bg-white flex items-center justify-between shrink-0">
        <div className="flex items-center min-w-0">
          <button onClick={onBack} className="mr-3 p-2 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-gray-800 transition-colors shrink-0">
            ←
          </button>
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500/25 to-teal-500/20 border border-emerald-400/30 flex items-center justify-center mr-3 text-emerald-300 shrink-0">
            <MessageSquare size={16} />
          </div>
          <div className="min-w-0">
            {editingName ? (
              <div className="flex items-center gap-1">
                <input
                  value={tempName}
                  onChange={(e) => setTempName(e.target.value)}
                  className="text-sm font-bold text-gray-800 border border-blue-400 rounded px-2 py-0.5 outline-none"
                  autoFocus
                />
                <button onClick={() => { setAppInfo({ ...appInfo, name: tempName }); setEditingName(false); }} className="p-1 text-green-600 hover:bg-green-50 rounded">
                  <Check size={14} />
                </button>
                <button onClick={() => { setTempName(appInfo.name); setEditingName(false); }} className="p-1 text-gray-400 hover:bg-gray-100 rounded">
                  <XIcon size={14} />
                </button>
              </div>
            ) : (
              <h2 className="text-sm font-bold text-gray-800 leading-tight flex items-center gap-1">
                {appInfo.name}
                <button onClick={() => { setTempName(appInfo.name); setEditingName(true); }} className="text-gray-400 hover:text-blue-600 p-0.5">
                  <Edit2 size={12} />
                </button>
              </h2>
            )}
            <p className="text-[10px] text-gray-500 font-mono">App ID: {app.id} · 对话型应用</p>
          </div>
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => setShowPreview(true)}
            className="px-3 py-1.5 text-xs border border-gray-300 text-gray-700 rounded hover:bg-gray-50 flex items-center gap-1"
          >
            <Play size={14} /> 预览测试
          </button>
          <div className="relative group inline-block">
            <button onClick={() => handleSave()} className="px-4 py-1.5 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700 flex items-center gap-1">
              <Save size={14} /> 保存
            </button>
            <div className="absolute top-full right-0 mt-1 hidden group-hover:block w-36 bg-white rounded-lg shadow-xl border border-gray-100 z-50 overflow-hidden">
              <button onClick={() => handleSave('published')} className="w-full text-left px-4 py-2.5 text-xs text-gray-700 hover:bg-blue-50 hover:text-blue-600 font-medium border-b border-gray-50">
                🚀 保存并上架
              </button>
              <button onClick={() => handleSave('unpublished')} className="w-full text-left px-4 py-2.5 text-xs text-gray-500 hover:bg-gray-50">
                ⬇️ 保存并下架
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 表单主体 */}
      <div className="flex-1 overflow-y-auto bg-[#f8f9fa] p-8">
        <div className="max-w-3xl mx-auto space-y-6">
          {/* 基础信息 */}
          <section className="bg-white rounded-xl border border-gray-200 p-6">
            <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-2 border-blue-600 pl-2 flex items-center gap-2">
              <Info size={14} className="text-blue-600" /> 基础信息
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">应用名称</label>
                <input
                  value={appInfo.name}
                  onChange={(e) => setAppInfo({ ...appInfo, name: e.target.value })}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">应用描述</label>
                <textarea
                  rows={2}
                  value={appInfo.desc}
                  onChange={(e) => setAppInfo({ ...appInfo, desc: e.target.value })}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 resize-none"
                  placeholder="说明这个对话 Agent 的能力和场景..."
                />
              </div>
            </div>
          </section>

          {/* AI 能力 */}
          <section className="bg-white rounded-xl border border-gray-200 p-6">
            <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-2 border-blue-600 pl-2 flex items-center gap-2">
              <Brain size={14} className="text-blue-600" /> AI 能力
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  <span className="text-red-500 mr-1">*</span>选择平台 AI 能力
                </label>
                <GlassSelect
                  value={capabilityId}
                  onChange={(e) => setCapabilityId(e.target.value)}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 bg-white"
                >
                  {PLATFORM_AI_CAPABILITIES.filter((c) => c.type === 'text').map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id} — {c.name} ({c.provider})
                    </option>
                  ))}
                </GlassSelect>
                {currentCap && (
                  <p className="text-[11px] text-gray-400 mt-1">
                    供应商：{currentCap.provider} · 类型：{currentCap.type.toUpperCase()}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">温度 (0-2)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={2}
                    value={temperature}
                    onChange={(e) => setTemperature(parseFloat(e.target.value))}
                    className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">最大 Token</label>
                  <input
                    type="number"
                    value={maxTokens}
                    onChange={(e) => setMaxTokens(parseInt(e.target.value, 10) || 0)}
                    className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 提示词配置 */}
          <section className="bg-white rounded-xl border border-gray-200 p-6">
            <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-2 border-blue-600 pl-2 flex items-center gap-2">
              <Sparkles size={14} className="text-blue-600" /> 提示词配置
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">引入提示词预设</label>
                <GlassSelect
                  value={presetId}
                  onChange={(e) => applyPreset(e.target.value)}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 bg-white"
                >
                  <option value="">不使用预设</option>
                  {PLATFORM_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </GlassSelect>
                <p className="text-[11px] text-gray-400 mt-1">
                  选择预设会自动填入系统提示词，仍可在下方编辑。
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">系统提示词 (System Prompt)</label>
                <textarea
                  rows={8}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 resize-none font-mono leading-relaxed"
                  placeholder="设定 Agent 的角色、风格、行为准则..."
                />
                <p className="text-[11px] text-gray-400 mt-1">{systemPrompt.length} 字符</p>
              </div>
            </div>
          </section>

          {/* 技能与工具 */}
          <section className="bg-white rounded-xl border border-gray-200 p-6">
            <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-2 border-blue-600 pl-2 flex items-center gap-2">
              <Wrench size={14} className="text-blue-600" /> 技能与工具授权
            </h3>
            <p className="text-xs text-gray-500 mb-4">Agent 可调用的内置技能。高风险工具调用前会向用户弹确认框。</p>
            <div className="grid grid-cols-2 gap-2">
              {PLATFORM_TOOLS.map((tool) => {
                const on = enabledTools.includes(tool.id);
                return (
                  <label
                    key={tool.id}
                    className={`flex items-start gap-2 p-3 rounded-lg border cursor-pointer transition-colors ${
                      on ? 'border-blue-300 bg-blue-50/50' : 'border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggleTool(tool.id)}
                      className="mt-1 w-4 h-4 accent-blue-600"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium text-gray-800">{tool.name}</span>
                        {tool.risky && (
                          <span className="text-[9px] bg-orange-100 text-orange-700 border border-orange-200 rounded px-1 py-0.5 font-medium flex items-center gap-0.5">
                            <AlertTriangle size={9} /> 高风险
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">{tool.description}</p>
                      <p className="text-[10px] text-gray-400 font-mono mt-0.5">{tool.id}</p>
                    </div>
                  </label>
                );
              })}
            </div>

            <hr className="border-gray-100 my-5" />

            <h4 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-2">
              <Server size={14} className="text-purple-600" /> MCP 服务器
            </h4>
            <p className="text-xs text-gray-500 mb-3">挂载外部 MCP 服务，扩展 Agent 能力边界。</p>
            <div className="space-y-2">
              {PLATFORM_MCP_SERVERS.map((mcp) => {
                const on = enabledMCP.includes(mcp.id);
                return (
                  <label
                    key={mcp.id}
                    className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-colors ${
                      on ? 'border-purple-300 bg-purple-50/50' : 'border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Server size={16} className="text-purple-500 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-800">{mcp.name}</p>
                        <p className="text-xs text-gray-500 truncate">{mcp.description}</p>
                        <p className="text-[10px] text-gray-400 font-mono truncate">{mcp.endpoint}</p>
                      </div>
                    </div>
                    <input type="checkbox" checked={on} onChange={() => toggleMCP(mcp.id)} className="w-4 h-4 accent-purple-600" />
                  </label>
                );
              })}
              <button className="w-full p-3 border-2 border-dashed border-gray-300 rounded-lg text-sm text-gray-500 hover:border-purple-300 hover:text-purple-600 hover:bg-purple-50/50 transition-colors flex items-center justify-center gap-1">
                <Plus size={14} /> 添加 MCP 服务器
              </button>
            </div>
          </section>

          {/* 业务线授权 */}
          <section className="bg-white rounded-xl border border-gray-200 p-6">
            <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-2 border-blue-600 pl-2 flex items-center gap-2">
              <Briefcase size={14} className="text-blue-600" /> 业务线授权
            </h3>
            <p className="text-xs text-gray-500 mb-3">选择允许调用该对话 Agent 的业务线。</p>
            <div className="space-y-2">
              {PLATFORM_BUSINESS_LINES.map((b) => {
                const on = authorizedBizLines.includes(b.id);
                return (
                  <label
                    key={b.id}
                    className={`flex items-center justify-between p-3 border rounded-lg cursor-pointer transition-colors ${
                      on ? 'border-blue-300 bg-blue-50/50' : 'border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-xs font-bold">
                        {b.manager.charAt(0)}
                      </div>
                      <div>
                        <p className="text-sm font-medium text-gray-800">{b.name}</p>
                        <p className="text-xs text-gray-500">负责人：{b.manager}</p>
                      </div>
                    </div>
                    <input type="checkbox" checked={on} onChange={() => toggleBiz(b.id)} className="w-4 h-4 accent-blue-600" />
                  </label>
                );
              })}
            </div>
          </section>

          <p className="text-center text-xs text-gray-400 py-4">
            修改完成后点击右上角"保存"或"保存并上架"。
          </p>
        </div>
      </div>

      {/* 预览测试模态 */}
      {showPreview && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-6">
          <div className="bg-white rounded-2xl shadow-2xl flex flex-col w-full max-w-6xl h-full max-h-[90vh] overflow-hidden">
            <div className="h-12 px-4 border-b border-gray-200 flex items-center justify-between bg-white shrink-0">
              <div className="flex items-center gap-2">
                <Play size={14} className="text-blue-600" />
                <h3 className="text-sm font-bold text-gray-800">预览测试 — {appInfo.name}</h3>
                <span className="text-[10px] bg-blue-50 text-blue-600 border border-blue-100 rounded px-1.5 py-0.5 font-medium">沙箱</span>
              </div>
              <button
                onClick={() => setShowPreview(false)}
                className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500"
              >
                <XIcon size={16} />
              </button>
            </div>
            <div className="flex-1 dark bg-[#0a0a0a] overflow-hidden">
              <ChatAgentPage />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
