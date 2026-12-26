import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  EyeOff,
  Lock,
  Plus,
  Power,
  Search,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  ModelHyperparamItem,
  ModelHyperparamValueType,
  ModelType,
} from '../../types/platform';
import {
  findHyperparamSpec,
  MODEL_HYPERPARAM_REGISTRY,
  type HyperparamSchemaSpec as HyperparamRegistrySpec,
} from '../../utils/modelConfigRegistry';
import { GlassSelect } from '../obsidian/GlassSelect';

interface Props {
  modelType: ModelType;
  enabled: boolean;
  items: ModelHyperparamItem[];
  onChangeEnabled: (enabled: boolean) => void;
  onChangeItems: (items: ModelHyperparamItem[]) => void;
}

const VALUE_TYPE_LABELS: Record<ModelHyperparamValueType, string> = {
  number: '小数',
  integer: '整数',
  boolean: '布尔',
  enum: '枚举',
  string: '文本',
  string_array: '数组',
  json: 'JSON',
};

function formatPreviewValue(item: ModelHyperparamItem): string {
  if (typeof item.value === 'boolean') return item.value ? 'true' : 'false';
  if (Array.isArray(item.value)) return `[${item.value.join(', ')}]`;
  return String(item.value ?? '');
}

function ParamKeyCombobox({
  value,
  modelType,
  disabled,
  usedKeys,
  onSelectSpec,
  onTypeCustomKey,
}: {
  value: string;
  modelType: ModelType;
  disabled?: boolean;
  usedKeys: Set<string>;
  onSelectSpec: (spec: HyperparamRegistrySpec) => void;
  onTypeCustomKey: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const { recommended, others } = useMemo(() => {
    const q = value.trim().toLowerCase();
    const matched = MODEL_HYPERPARAM_REGISTRY.filter((spec) => {
      if (!q) return true;
      return (
        spec.key.toLowerCase().includes(q) ||
        spec.label.toLowerCase().includes(q) ||
        spec.category.toLowerCase().includes(q) ||
        spec.description.toLowerCase().includes(q) ||
        spec.providers.some((p) => p.toLowerCase().includes(q))
      );
    });
    const rec: HyperparamRegistrySpec[] = [];
    const rest: HyperparamRegistrySpec[] = [];
    for (const s of matched) {
      if (s.modelTypes.includes(modelType)) rec.push(s);
      else rest.push(s);
    }
    return { recommended: rec, others: rest };
  }, [value, modelType]);

  const exactSpec = findHyperparamSpec(value);

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          disabled={disabled}
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onTypeCustomKey(e.target.value);
            if (!open) setOpen(true);
          }}
          placeholder="选择参数"
          aria-label="选择或输入超参数名称"
          className="w-full h-8 pl-7 pr-6 text-xs font-mono bg-white border border-slate-200 rounded-md text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-blue-600 disabled:bg-slate-100 disabled:text-slate-400"
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer disabled:cursor-not-allowed"
          aria-label="展开参数列表"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {open && !disabled && (
        <div className="absolute left-0 right-0 top-9 z-40 bg-white border border-slate-200 rounded-lg shadow-xl max-h-60 overflow-y-auto py-1 text-xs">
          {value.trim() && !exactSpec && (
            <div className="px-2.5 py-1.5 bg-blue-50/70 border-b border-blue-100 text-[11px] text-blue-700 flex items-center justify-between gap-2">
              <span className="truncate">
                直接使用自定义参数：<span className="font-mono font-semibold">{value.trim()}</span>
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-blue-700 font-medium hover:underline shrink-0 cursor-pointer"
              >
                确认
              </button>
            </div>
          )}

          {recommended.length > 0 && (
            <>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 bg-slate-50/80">
                适配当前「{modelType}」（{recommended.length}）
              </div>
              {recommended.map((spec) => {
                const alreadyUsed = usedKeys.has(spec.key) && spec.key !== value.trim();
                return (
                  <button
                    key={spec.key}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelectSpec(spec);
                      setOpen(false);
                    }}
                    className={`w-full px-2.5 py-1.5 text-left hover:bg-blue-50/70 flex items-start justify-between gap-2 cursor-pointer ${
                      spec.key === value.trim() ? 'bg-blue-50 text-blue-700' : 'text-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-slate-900">{spec.key}</span>
                        <span className="text-[11px] text-slate-500 truncate">{spec.label}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5">{spec.description}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px]">
                        {VALUE_TYPE_LABELS[spec.valueType]}
                      </span>
                      {alreadyUsed && (
                        <span className="text-[10px] text-amber-600">已添加</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </>
          )}

          {others.length > 0 && (
            <>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 bg-slate-50/80 border-t border-slate-100">
                其他跨厂商调用超参数（{others.length}）
              </div>
              {others.map((spec) => {
                const alreadyUsed = usedKeys.has(spec.key) && spec.key !== value.trim();
                return (
                  <button
                    key={spec.key}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelectSpec(spec);
                      setOpen(false);
                    }}
                    className={`w-full px-2.5 py-1.5 text-left hover:bg-blue-50/70 flex items-start justify-between gap-2 cursor-pointer ${
                      spec.key === value.trim() ? 'bg-blue-50 text-blue-700' : 'text-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-medium text-slate-800">{spec.key}</span>
                        <span className="text-[11px] text-slate-500 truncate">{spec.label}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5">
                        {spec.category} · {spec.providers.slice(0, 3).join('/')}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px]">
                        {VALUE_TYPE_LABELS[spec.valueType]}
                      </span>
                      {alreadyUsed && <span className="text-[10px] text-amber-600">已添加</span>}
                    </div>
                  </button>
                );
              })}
            </>
          )}

          {recommended.length === 0 && others.length === 0 && (
            <div className="px-3 py-2.5 text-[11px] text-slate-500">
              未匹配预置超参数，继续输入即可作为自定义推理参数键名保存。
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ParamValueControl({
  item,
  disabled,
  onChangeValue,
  onChangeCustomType,
}: {
  item: ModelHyperparamItem;
  disabled?: boolean;
  onChangeValue: (val: string | number | boolean | string[]) => void;
  onChangeCustomType: (valueType: ModelHyperparamValueType) => void;
}) {
  const hasKey = item.key.trim().length > 0;
  const spec = findHyperparamSpec(item.key);
  const effectiveType: ModelHyperparamValueType = spec ? spec.valueType : (item.valueType || 'string');

  // 左侧尚未选择/输入参数时，右侧展示不可编辑的「填写数值」输入框
  if (!hasKey) {
    return (
      <div className="flex-1 min-w-0">
        <input
          type="text"
          disabled
          readOnly
          value=""
          placeholder="填写数值"
          aria-label="填写数值（请先选择参数）"
          className="w-full h-8 px-2.5 text-xs bg-slate-100 border border-slate-200 rounded-md text-slate-400 placeholder:text-slate-400 cursor-not-allowed"
        />
      </div>
    );
  }

  // 1. 布尔开关
  if (effectiveType === 'boolean') {
    const boolVal = Boolean(item.value);
    return (
      <div className="flex-1 min-w-0 flex items-center gap-1.5">
        <div className="flex-1 h-8 px-2.5 rounded-md border border-slate-200 bg-white flex items-center justify-between">
          <span className="text-xs font-mono text-slate-700">{boolVal ? 'true' : 'false'}</span>
          <button
            type="button"
            role="switch"
            aria-checked={boolVal}
            disabled={disabled}
            onClick={() => onChangeValue(!boolVal)}
            className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
              boolVal ? 'bg-blue-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                boolVal ? 'translate-x-[15px]' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
        {!spec && (
          <CustomTypeMiniSelect value={effectiveType} disabled={disabled} onChange={onChangeCustomType} />
        )}
      </div>
    );
  }

  // 2. 枚举下拉
  if (effectiveType === 'enum' && spec?.enumOptions && spec.enumOptions.length > 0) {
    const strVal = String(item.value ?? spec.defaultValue ?? spec.enumOptions[0].value);
    const hasCurrent = spec.enumOptions.some((opt) => opt.value === strVal);
    const options = hasCurrent
      ? spec.enumOptions
      : [{ value: strVal, label: strVal }, ...spec.enumOptions];
    return (
      <div className="flex-1 min-w-0">
        <GlassSelect
          disabled={disabled}
          value={strVal}
          onChange={(e) => onChangeValue(e.target.value)}
          aria-label={`${item.key} 参数选项`}
          className="w-full h-8 px-2 text-xs font-mono bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-600 disabled:bg-slate-100"
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </GlassSelect>
      </div>
    );
  }

  // 3. 数值 / 整数（带清晰上下调节按钮）
  if (effectiveType === 'number' || effectiveType === 'integer') {
    const step = spec?.step ?? (effectiveType === 'integer' ? 1 : 0.1);
    const min = spec?.min;
    const max = spec?.max;
    const numVal =
      typeof item.value === 'number' && !Number.isNaN(item.value)
        ? item.value
        : Number(item.value || 0);

    const clampAndRound = (next: number) => {
      let clamped = next;
      if (min !== undefined && clamped < min) clamped = min;
      if (max !== undefined && clamped > max) clamped = max;
      if (effectiveType === 'integer') return Math.round(clamped);
      return Number(clamped.toFixed(4));
    };

    return (
      <div className="flex-1 min-w-0 flex items-center gap-1.5">
        <div className="flex-1 flex items-center h-8 bg-white border border-slate-200 rounded-md overflow-hidden focus-within:border-blue-600">
          <input
            type="number"
            disabled={disabled}
            step={step}
            min={min}
            max={max}
            value={item.value === '' ? '' : numVal}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '') {
                onChangeValue('');
                return;
              }
              const parsed = Number(raw);
              if (!Number.isNaN(parsed)) {
                onChangeValue(effectiveType === 'integer' ? Math.round(parsed) : parsed);
              }
            }}
            placeholder="填写数值"
            aria-label={`${item.key} 数值`}
            className="w-full h-full px-2.5 text-xs font-mono tabular-nums text-slate-900 focus:outline-none disabled:bg-slate-100"
          />
          <div className="flex flex-col border-l border-slate-200 bg-slate-50 h-full shrink-0">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChangeValue(clampAndRound(numVal + step))}
              aria-label={`增加 ${item.key}`}
              className="flex-1 px-1.5 flex items-center justify-center text-slate-500 hover:text-blue-600 hover:bg-blue-50/70 cursor-pointer disabled:opacity-40"
            >
              <ChevronUp className="w-3 h-3" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChangeValue(clampAndRound(numVal - step))}
              aria-label={`减少 ${item.key}`}
              className="flex-1 px-1.5 flex items-center justify-center text-slate-500 hover:text-blue-600 hover:bg-blue-50/70 border-t border-slate-200 cursor-pointer disabled:opacity-40"
            >
              <ChevronDown className="w-3 h-3" />
            </button>
          </div>
        </div>
        {!spec && (
          <CustomTypeMiniSelect value={effectiveType} disabled={disabled} onChange={onChangeCustomType} />
        )}
      </div>
    );
  }

  // 4. 字符串数组
  if (effectiveType === 'string_array') {
    const textVal = Array.isArray(item.value) ? item.value.join(', ') : String(item.value ?? '');
    return (
      <div className="flex-1 min-w-0 flex items-center gap-1.5">
        <input
          type="text"
          disabled={disabled}
          value={textVal}
          onChange={(e) => {
            const parts = e.target.value
              .split(/[,，]/)
              .map((s) => s.trim())
              .filter(Boolean);
            onChangeValue(parts.length > 0 ? parts : e.target.value);
          }}
          placeholder="多项用逗号分隔"
          aria-label={`${item.key} 数组值`}
          className="flex-1 min-w-0 h-8 px-2.5 text-xs font-mono bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-100"
        />
        {!spec && (
          <CustomTypeMiniSelect value={effectiveType} disabled={disabled} onChange={onChangeCustomType} />
        )}
      </div>
    );
  }

  // 5. 文本 / JSON / 自定义参数
  return (
    <div className="flex-1 min-w-0 flex items-center gap-1.5">
      <input
        type="text"
        disabled={disabled}
        value={String(item.value ?? '')}
        onChange={(e) => onChangeValue(e.target.value)}
        placeholder="填写数值"
        aria-label={`${item.key} 参数值`}
        className="flex-1 min-w-0 h-8 px-2.5 text-xs font-mono bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 disabled:bg-slate-100"
      />
      {!spec && (
        <CustomTypeMiniSelect value={effectiveType} disabled={disabled} onChange={onChangeCustomType} />
      )}
    </div>
  );
}

function CustomTypeMiniSelect({
  value,
  disabled,
  onChange,
}: {
  value: ModelHyperparamValueType;
  disabled?: boolean;
  onChange: (next: ModelHyperparamValueType) => void;
}) {
  return (
    <GlassSelect
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value as ModelHyperparamValueType)}
      title="自定义参数值类型"
      className="h-8 px-1.5 text-[11px] bg-slate-50 border border-slate-200 rounded-md text-slate-600 shrink-0 focus:outline-none focus:border-blue-600"
    >
      <option value="string">文本</option>
      <option value="number">数字</option>
      <option value="integer">整数</option>
      <option value="boolean">布尔</option>
      <option value="string_array">数组</option>
    </GlassSelect>
  );
}

export function ModelHyperparamEditor({
  modelType,
  enabled,
  items,
  onChangeEnabled,
  onChangeItems,
}: Props) {
  const [expanded, setExpanded] = useState(false);

  const usedKeys = useMemo(
    () => new Set(items.map((it) => it.key.trim()).filter(Boolean)),
    [items]
  );

  const validItems = useMemo(
    () => items.filter((it) => it.key.trim().length > 0),
    [items]
  );

  const handleAddRow = () => {
    const newRow: ModelHyperparamItem = {
      id: `hp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      key: '',
      valueType: 'string',
      value: '',
      isCustom: false,
      enabled: true,
      allowDownstreamEdit: true,
    };
    onChangeItems([...items, newRow]);
    if (!expanded) setExpanded(true);
  };

  const handleToggleRowEnabled = (id: string) => {
    onChangeItems(
      items.map((it) => (it.id === id ? { ...it, enabled: it.enabled === false ? true : false } : it))
    );
  };

  const handleToggleRowDownstreamEdit = (id: string) => {
    onChangeItems(
      items.map((it) =>
        it.id === id ? { ...it, allowDownstreamEdit: it.allowDownstreamEdit === false ? true : false } : it
      )
    );
  };

  const handleRemoveRow = (id: string) => {
    onChangeItems(items.filter((it) => it.id !== id));
  };

  const handleSelectSpec = (id: string, spec: HyperparamRegistrySpec) => {
    onChangeItems(
      items.map((it) =>
        it.id === id
          ? {
              ...it,
              key: spec.key,
              valueType: spec.valueType,
              value: spec.defaultValue,
              isCustom: false,
            }
          : it
      )
    );
  };

  const handleTypeCustomKey = (id: string, rawKey: string) => {
    const matched = findHyperparamSpec(rawKey);
    onChangeItems(
      items.map((it) => {
        if (it.id !== id) return it;
        if (matched) {
          return {
            ...it,
            key: rawKey,
            valueType: matched.valueType,
            value:
              it.key.trim().toLowerCase() === matched.key.toLowerCase()
                ? it.value
                : matched.defaultValue,
            isCustom: false,
          };
        }
        return {
          ...it,
          key: rawKey,
          isCustom: rawKey.trim().length > 0,
        };
      })
    );
  };

  const handleUpdateValue = (id: string, val: string | number | boolean | string[]) => {
    onChangeItems(items.map((it) => (it.id === id ? { ...it, value: val } : it)));
  };

  const handleUpdateCustomType = (id: string, nextType: ModelHyperparamValueType) => {
    onChangeItems(
      items.map((it) => {
        if (it.id !== id) return it;
        let coerced: string | number | boolean | string[] = it.value;
        if (nextType === 'boolean') coerced = Boolean(it.value && it.value !== 'false' && it.value !== '0');
        else if (nextType === 'number' || nextType === 'integer') {
          const n = Number(it.value);
          coerced = Number.isFinite(n) ? (nextType === 'integer' ? Math.round(n) : n) : 0;
        } else if (nextType === 'string_array') {
          coerced = Array.isArray(it.value) ? it.value : String(it.value || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
        } else {
          coerced = Array.isArray(it.value) ? it.value.join(', ') : String(it.value ?? '');
        }
        return { ...it, valueType: nextType, value: coerced };
      })
    );
  };

  return (
    <div className="border border-slate-200 rounded-lg bg-white overflow-visible">
      {/* 可点击超参数区域顶栏 */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (!expanded) setExpanded(true);
        }}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !expanded) {
            e.preventDefault();
            setExpanded(true);
          }
        }}
        className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors rounded-t-lg ${
          expanded
            ? 'bg-slate-50 border-b border-slate-200'
            : 'bg-slate-50/70 hover:bg-slate-100/80 cursor-pointer rounded-b-lg'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
          )}
          <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span className="text-xs font-semibold text-slate-800">调用超参数</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
              enabled
                ? 'bg-blue-50 text-blue-700 border border-blue-200/70'
                : 'bg-slate-200/80 text-slate-600'
            }`}
          >
            {enabled ? `已启用 · ${validItems.length} 项` : '已禁用'}
          </span>
        </div>

        {expanded ? (
          <div
            className="flex items-center gap-1.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => onChangeEnabled(!enabled)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                enabled
                  ? 'bg-white border-amber-200 text-amber-700 hover:bg-amber-50'
                  : 'bg-blue-600 border-blue-600 text-white hover:bg-blue-700'
              }`}
            >
              <Power className="w-3 h-3" />
              {enabled ? '禁用超参数' : '启用超参数'}
            </button>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <EyeOff className="w-3 h-3" />
              隐藏内容块
            </button>
          </div>
        ) : (
          <span className="text-[11px] text-blue-600 font-medium">点击展开配置</span>
        )}
      </div>

      {/* 收起态预览摘要 */}
      {!expanded && validItems.length > 0 && (
        <div
          onClick={() => setExpanded(true)}
          className="px-3.5 py-2 border-t border-slate-100 bg-white rounded-b-lg flex flex-wrap items-center gap-1.5 cursor-pointer hover:bg-slate-50/50"
        >
          {validItems.slice(0, 4).map((it) => {
            const rowDisabled = !enabled || it.enabled === false;
            const rowLocked = it.allowDownstreamEdit === false;
            return (
              <span
                key={it.id}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[11px] border ${
                  rowDisabled
                    ? 'bg-slate-50 border-slate-200 text-slate-400 line-through'
                    : rowLocked
                    ? 'bg-amber-50/70 border-amber-200 text-amber-800'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                {rowLocked && !rowDisabled && <Lock className="w-2.5 h-2.5 shrink-0" />}
                {it.key}={formatPreviewValue(it)}
              </span>
            );
          })}
          {validItems.length > 4 && (
            <span className="text-[11px] text-slate-400">+{validItems.length - 4} 项</span>
          )}
        </div>
      )}

      {/* 展开态内容块 */}
      {expanded && (
        <div className="p-3.5 space-y-2.5 bg-white rounded-b-lg">
          {!enabled && (
            <div className="px-3 py-2 rounded-md bg-amber-50 border border-amber-200/80 text-[11px] text-amber-800">
              调用超参数当前已禁用，模型推理时将不附加下方参数（保留配置以便随时重新启用）。
            </div>
          )}

          <div className="text-[11px] text-slate-500">
            此处仅配置<strong>推理调用阶段</strong>默认超参数（与模型训练超参数相互独立）。左侧支持搜索筛选或直接输入自定义参数名。
          </div>

          {items.length === 0 ? (
            <div className="py-5 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 text-xs text-slate-500">
              暂无调用超参数字段，点击下方「添加字段」新增参数
            </div>
          ) : (
            <div className={`space-y-2 ${!enabled ? 'opacity-60' : ''}`}>
              {items.map((item) => {
                const spec = findHyperparamSpec(item.key);
                const rowEnabled = item.enabled !== false;
                const rowEditableDownstream = item.allowDownstreamEdit !== false;
                const rowControlsDisabled = !enabled || !rowEnabled;
                return (
                  <div
                    key={item.id}
                    className={`space-y-1 ${!rowEnabled ? 'opacity-60' : ''}`}
                  >
                    <div className="flex items-center gap-1.5">
                      {/* 单项启用开关 */}
                      <button
                        type="button"
                        disabled={!enabled}
                        onClick={() => handleToggleRowEnabled(item.id)}
                        title={rowEnabled ? '当前已启用（点击停用并清理下游该参数）' : '当前已停用（点击重新启用）'}
                        aria-label={`${rowEnabled ? '停用' : '启用'}参数 ${item.key || '未命名'}`}
                        className={`h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer disabled:opacity-40 ${
                          rowEnabled
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'border-slate-200 bg-slate-100 text-slate-400 hover:text-slate-600'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>

                      {/* 左侧：参数选择 / 自定义输入 */}
                      <ParamKeyCombobox
                        value={item.key}
                        modelType={modelType}
                        disabled={rowControlsDisabled}
                        usedKeys={usedKeys}
                        onSelectSpec={(s) => handleSelectSpec(item.id, s)}
                        onTypeCustomKey={(k) => handleTypeCustomKey(item.id, k)}
                      />

                      {/* 右侧：动态数值控件（未选参数前不可编辑；锁定下游时模型侧仍可修改） */}
                      <ParamValueControl
                        item={item}
                        disabled={rowControlsDisabled}
                        onChangeValue={(v) => handleUpdateValue(item.id, v)}
                        onChangeCustomType={(t) => handleUpdateCustomType(item.id, t)}
                      />

                      {/* 下游编辑权限锁定开关 */}
                      <button
                        type="button"
                        disabled={rowControlsDisabled}
                        onClick={() => handleToggleRowDownstreamEdit(item.id)}
                        title={
                          rowEditableDownstream
                            ? '允许下游编辑（点击锁定为下游只读，运行时强制使用模型值）'
                            : '已锁定下游编辑（下游只读且运行时强制生效；模型侧仍可修改）'
                        }
                        aria-label={`${rowEditableDownstream ? '锁定下游编辑' : '允许下游编辑'} ${item.key || '未命名'}`}
                        className={`h-8 px-2 shrink-0 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                          rowEditableDownstream
                            ? 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-600'
                            : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        }`}
                      >
                        {rowEditableDownstream ? (
                          <Unlock className="w-3 h-3 shrink-0" />
                        ) : (
                          <Lock className="w-3 h-3 shrink-0" />
                        )}
                        <span className="hidden sm:inline">{rowEditableDownstream ? '可改' : '锁定'}</span>
                      </button>

                      {/* 删除字段 */}
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(item.id)}
                        title="删除该超参数字段"
                        aria-label={`删除字段 ${item.key || '未命名'}`}
                        className="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-md border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="pl-9 text-[10px] text-slate-400 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {!rowEnabled
                          ? '已停用：保存后将从下游能力与应用自动清理'
                          : !rowEditableDownstream
                          ? '下游只读锁定：下游不可覆盖，运行时强制应用当前模型值'
                          : spec
                          ? `${spec.label}：${spec.description}`
                          : '自定义推理超参数（下游可继承与覆写）'}
                      </span>
                      {spec && spec.min !== undefined && spec.max !== undefined && (
                        <span className="font-mono shrink-0">
                          [{spec.min} ~ {spec.max}]
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="pt-1 flex items-center justify-between">
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 rounded-md cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              添加字段
            </button>
            <span className="text-[11px] text-slate-400">
              内置 {MODEL_HYPERPARAM_REGISTRY.length} 项跨厂商推理参数 · 支持任意自定义键名
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
