import { useEffect } from 'react';
import { Settings2, X, AlertCircle } from 'lucide-react';
import { Node } from '@xyflow/react';
import { useForm, Controller } from 'react-hook-form';
import { GlassSelect } from '../obsidian/GlassSelect';

interface PropertyPanelProps {
  selectedNode: Node | null;
  onClose: () => void;
  onNodeUpdate: (id: string, data: any) => void;
}

export function PropertyPanel({ selectedNode, onClose, onNodeUpdate }: PropertyPanelProps) {
  const { control, handleSubmit, reset, formState: { errors } } = useForm({
    defaultValues: selectedNode?.data || {}
  });

  // Reset form when selected node changes
  useEffect(() => {
    if (selectedNode) {
      reset(selectedNode.data);
    }
  }, [selectedNode?.id, reset]); // Only reset when ID changes to avoid losing focus

  if (!selectedNode) {
    return null;
  }

  const onSubmit = (formData: any) => {
    onNodeUpdate(selectedNode.id, {
      ...selectedNode.data,
      ...formData
    });
  };

  const handleBlur = () => {
    handleSubmit(onSubmit)();
  };

  return (
    <div className="w-80 h-full border-l border-white/10 bg-black/40 backdrop-blur-md flex flex-col transition-all duration-300 z-10">
      <div className="flex items-center justify-between p-4 border-b border-white/10">
        <div>
          <h2 className="text-sm font-semibold text-white">Properties</h2>
          <p className="text-xs text-white/50">{selectedNode.type} Node</p>
        </div>
        <button 
          onClick={onClose}
          className="p-1.5 rounded-md hover:bg-white/10 text-white/50 hover:text-white transition-colors"
        >
          <X size={16} />
        </button>
      </div>
      
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {/* Port Status Section */}
        {(selectedNode.data.inputs?.length > 0 || selectedNode.data.outputs?.length > 0) && (
          <div className="space-y-3 mb-6 bg-white/5 rounded-lg p-3 border border-white/10">
            <h3 className="text-[11px] font-semibold text-white/40 uppercase tracking-wider">Port Connections</h3>
            
            {selectedNode.data.inputs?.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs text-white/60 font-medium">Inputs</div>
                {selectedNode.data.inputs.map((input: any) => (
                  <div key={input.id} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${input.type === 'string' ? 'bg-blue-400' : input.type === 'file' ? 'bg-pink-400' : input.type === 'object' ? 'bg-purple-400' : 'bg-gray-400'}`} />
                      <span className="text-white/80">{input.label}</span>
                    </div>
                    <span className="text-[10px] text-white/40 bg-white/10 px-1.5 py-0.5 rounded">{input.type}</span>
                  </div>
                ))}
              </div>
            )}

            {selectedNode.data.outputs?.length > 0 && (
              <div className="space-y-2 mt-3">
                <div className="text-xs text-white/60 font-medium">Outputs</div>
                {selectedNode.data.outputs.map((output: any) => (
                  <div key={output.id} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${output.type === 'string' ? 'bg-blue-400' : output.type === 'file' ? 'bg-pink-400' : output.type === 'object' ? 'bg-purple-400' : 'bg-gray-400'}`} />
                      <span className="text-white/80">{output.label}</span>
                    </div>
                    <span className="text-[10px] text-white/40 bg-white/10 px-1.5 py-0.5 rounded">{output.type}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <form className="space-y-4" onBlur={handleBlur} onSubmit={e => e.preventDefault()}>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-white/70">Node Label</label>
            <Controller
              name="label"
              control={control}
              rules={{ required: 'Label is required', minLength: { value: 2, message: 'Min length is 2' } }}
              render={({ field }) => (
                <input 
                  {...field}
                  value={field.value || ''}
                  type="text" 
                  className={`w-full bg-black/50 border ${errors.label ? 'border-red-500/50' : 'border-white/10'} rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors`}
                />
              )}
            />
            {errors.label && (
              <p className="text-[10px] text-red-400 flex items-center gap-1 mt-1">
                <AlertCircle size={10} />
                {errors.label.message as string}
              </p>
            )}
          </div>
          
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-white/70">Description</label>
            <Controller
              name="description"
              control={control}
              render={({ field }) => (
                <textarea 
                  {...field}
                  value={field.value || ''}
                  rows={3}
                  className="w-full bg-black/50 border border-white/10 rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors resize-none"
                />
              )}
            />
          </div>

          {selectedNode.type === 'llm' && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-white/70">Model Selection</label>
                <Controller
                  name="model"
                  control={control}
                  rules={{ required: 'Please select a model' }}
                  render={({ field }) => (
                    <GlassSelect 
                      {...field}
                      value={field.value || ''}
                      className={`w-full bg-black/50 border ${errors.model ? 'border-red-500/50' : 'border-white/10'} rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50 appearance-none`}
                    >
                      <option value="">Select a model...</option>
                      <option value="gpt-4">GPT-4o</option>
                      <option value="claude-3">Claude 3.5 Sonnet</option>
                      <option value="llama-3">Llama 3 70B</option>
                    </GlassSelect>
                  )}
                />
                {errors.model && (
                  <p className="text-[10px] text-red-400 flex items-center gap-1 mt-1">
                    <AlertCircle size={10} />
                    {errors.model.message as string}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-white/70">Max Tokens</label>
                <Controller
                  name="maxTokens"
                  control={control}
                  rules={{ 
                    min: { value: 1, message: 'Min 1 token' },
                    max: { value: 8192, message: 'Max 8192 tokens' },
                    pattern: { value: /^[0-9]+$/, message: 'Must be a number' }
                  }}
                  render={({ field }) => (
                    <input 
                      {...field}
                      value={field.value || ''}
                      type="number"
                      placeholder="2048"
                      className={`w-full bg-black/50 border ${errors.maxTokens ? 'border-red-500/50' : 'border-white/10'} rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50`}
                    />
                  )}
                />
                {errors.maxTokens && (
                  <p className="text-[10px] text-red-400 flex items-center gap-1 mt-1">
                    <AlertCircle size={10} />
                    {errors.maxTokens.message as string}
                  </p>
                )}
              </div>
            </>
          )}

          {selectedNode.type === 'prompt' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-white/70">System Prompt</label>
              <Controller
                name="systemPrompt"
                control={control}
                rules={{ required: 'System prompt cannot be empty', minLength: { value: 10, message: 'At least 10 characters' } }}
                render={({ field }) => (
                  <textarea 
                    {...field}
                    value={field.value || ''}
                    placeholder="Enter system prompt..."
                    rows={5}
                    className={`w-full bg-black/50 border ${errors.systemPrompt ? 'border-red-500/50' : 'border-white/10'} rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors font-mono`}
                  />
                )}
              />
              {errors.systemPrompt && (
                <p className="text-[10px] text-red-400 flex items-center gap-1 mt-1">
                  <AlertCircle size={10} />
                  {errors.systemPrompt.message as string}
                </p>
              )}
            </div>
          )}

          {selectedNode.type === 'database' && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-white/70">Database Selection</label>
                <Controller
                  name="databaseType"
                  control={control}
                  rules={{ required: 'Please select a database' }}
                  render={({ field }) => (
                    <GlassSelect 
                      {...field}
                      value={field.value || ''}
                      className={`w-full bg-black/50 border ${errors.databaseType ? 'border-red-500/50' : 'border-white/10'} rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50 appearance-none`}
                    >
                      <option value="">Select DB...</option>
                      <option value="postgres">PostgreSQL</option>
                      <option value="mongodb">MongoDB</option>
                      <option value="redis">Redis</option>
                    </GlassSelect>
                  )}
                />
                {errors.databaseType && (
                  <p className="text-[10px] text-red-400 flex items-center gap-1 mt-1">
                    <AlertCircle size={10} />
                    {errors.databaseType.message as string}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-white/70">Connection URL</label>
                <Controller
                  name="connectionUrl"
                  control={control}
                  rules={{ 
                    required: 'Connection URL is required',
                    pattern: {
                      value: /^(postgres|mongodb|redis)(?:\+srv)?:\/\//,
                      message: 'Invalid connection URL format'
                    }
                  }}
                  render={({ field }) => (
                    <input 
                      {...field}
                      value={field.value || ''}
                      type="password"
                      placeholder="postgres://user:pass@localhost/db"
                      className={`w-full bg-black/50 border ${errors.connectionUrl ? 'border-red-500/50' : 'border-white/10'} rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50`}
                    />
                  )}
                />
                {errors.connectionUrl && (
                  <p className="text-[10px] text-red-400 flex items-center gap-1 mt-1">
                    <AlertCircle size={10} />
                    {errors.connectionUrl.message as string}
                  </p>
                )}
              </div>
            </>
          )}

          {selectedNode.type === 'code' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-white/70">Language</label>
              <Controller
                name="language"
                control={control}
                rules={{ required: 'Language is required' }}
                render={({ field }) => (
                  <GlassSelect 
                    {...field}
                    value={field.value || ''}
                    className={`w-full bg-black/50 border ${errors.language ? 'border-red-500/50' : 'border-white/10'} rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50 appearance-none`}
                  >
                    <option value="">Select language...</option>
                    <option value="python">Python</option>
                    <option value="javascript">JavaScript</option>
                  </GlassSelect>
                )}
              />
              {errors.language && (
                <p className="text-[10px] text-red-400 flex items-center gap-1 mt-1">
                  <AlertCircle size={10} />
                  {errors.language.message as string}
                </p>
              )}
            </div>
          )}

          {selectedNode.type === 'text-process' && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-white/70">Operation</label>
                <Controller
                  name="operation"
                  control={control}
                  rules={{ required: 'Please select an operation' }}
                  render={({ field }) => (
                    <GlassSelect 
                      {...field}
                      value={field.value || ''}
                      className={`w-full bg-black/50 border ${errors.operation ? 'border-red-500/50' : 'border-white/10'} rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50 appearance-none`}
                    >
                      <option value="">Select operation...</option>
                      <option value="regex_extract">Regex Extract</option>
                      <option value="split">Split by Separator</option>
                      <option value="uppercase">To Uppercase</option>
                      <option value="lowercase">To Lowercase</option>
                    </GlassSelect>
                  )}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-white/70">Parameters</label>
                <Controller
                  name="parameter"
                  control={control}
                  render={({ field }) => (
                    <input 
                      {...field}
                      value={field.value || ''}
                      placeholder="e.g. Regex pattern or separator"
                      className="w-full bg-black/50 border border-white/10 rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50"
                    />
                  )}
                />
                <p className="text-[10px] text-white/40">Only required for Extract or Split.</p>
              </div>
            </>
          )}

          {selectedNode.type === 'condition' && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-white/70">Operator</label>
                <Controller
                  name="operator"
                  control={control}
                  render={({ field }) => (
                    <GlassSelect 
                      {...field}
                      value={field.value || ''}
                      className="w-full bg-black/50 border border-white/10 rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50 appearance-none"
                    >
                      <option value="==">Equals (==)</option>
                      <option value="!=">Not Equals (!=)</option>
                      <option value=">">Greater Than (&gt;)</option>
                      <option value="<">Less Than (&lt;)</option>
                      <option value="contains">Contains</option>
                    </GlassSelect>
                  )}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-white/70">Compare Value</label>
                <Controller
                  name="compareValue"
                  control={control}
                  render={({ field }) => (
                    <input 
                      {...field}
                      value={field.value || ''}
                      placeholder="Value to compare against"
                      className="w-full bg-black/50 border border-white/10 rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50"
                    />
                  )}
                />
              </div>
            </>
          )}

          {selectedNode.type === 'transform' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-white/70">Mapping Rules (JSON)</label>
              <Controller
                name="mappingRules"
                control={control}
                rules={{ 
                  validate: value => {
                    if (!value) return true;
                    try {
                      JSON.parse(value);
                      return true;
                    } catch {
                      return 'Must be valid JSON';
                    }
                  }
                }}
                render={({ field }) => (
                  <textarea 
                    {...field}
                    value={field.value || ''}
                    placeholder='{"newKey": "$.oldKey.path"}'
                    rows={6}
                    className={`w-full bg-black/50 border ${errors.mappingRules ? 'border-red-500/50' : 'border-white/10'} rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50 font-mono resize-none`}
                  />
                )}
              />
              {errors.mappingRules && (
                <p className="text-[10px] text-red-400 flex items-center gap-1 mt-1">
                  <AlertCircle size={10} />
                  {errors.mappingRules.message as string}
                </p>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
