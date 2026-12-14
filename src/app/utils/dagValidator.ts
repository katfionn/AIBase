import type { Node, Edge, Connection } from '@xyflow/react';
import type { AICapability, SimpleApp } from '../types/platform';

export interface ConnectionValidationResult {
  valid: boolean;
  reason?: string;
  cyclePath?: string[];
}

export interface GraphDiagnostic {
  id: string;
  severity: 'error' | 'warning';
  nodeId?: string;
  message: string;
}

export interface UpstreamVariableGroup {
  nodeId: string;
  nodeLabel: string;
  category: string;
  variables: { key: string; label: string; token: string }[];
}

/**
 * 检查添加一条 source -> target 有向边是否会形成环路 (A->B->C->A)。
 * 使用 DFS 从 target 出发搜索是否存在通往 source 的有向路径。
 */
export function findCyclePath(
  nodes: Node[],
  edges: Edge[],
  source: string,
  target: string
): string[] | null {
  if (source === target) return [source, target];

  const adjacency = new Map<string, string[]>();
  for (const e of edges) {
    const list = adjacency.get(e.source) || [];
    list.push(e.target);
    adjacency.set(e.source, list);
  }

  const visited = new Set<string>();
  const path: string[] = [];

  const dfs = (current: string): boolean => {
    if (current === source) {
      path.push(current);
      return true;
    }
    if (visited.has(current)) return false;
    visited.add(current);
    path.push(current);

    const neighbors = adjacency.get(current) || [];
    for (const next of neighbors) {
      if (dfs(next)) return true;
    }
    path.pop();
    return false;
  };

  if (dfs(target)) {
    const labelOf = (id: string) => {
      const n = nodes.find((x) => x.id === id);
      return (n?.data as any)?.label || id;
    };
    return [source, ...path].map(labelOf);
  }
  return null;
}

/**
 * 实时连线合法性校验（参考 Dify / n8n DAG 约束）：
 * 1. 禁止自环 (A -> A)
 * 2. 禁止重复连线（相同 source + sourceHandle + target + targetHandle）
 * 3. 禁止连向触发器节点（trigger 仅能作为 DAG 起点，入度必须为 0）
 * 4. 禁止从结束输出节点拉出边（end 仅能作为 DAG 终点，出度必须为 0）
 * 5. 严格拦截任意长度环路 (A -> B -> ... -> A)
 */
export function validateConnection(
  connection: Connection | { source: string | null; target: string | null; sourceHandle?: string | null; targetHandle?: string | null },
  nodes: Node[],
  edges: Edge[]
): ConnectionValidationResult {
  const { source, target, sourceHandle, targetHandle } = connection;
  if (!source || !target) {
    return { valid: false, reason: '连线起点或终点无效' };
  }

  if (source === target) {
    return { valid: false, reason: '禁止节点连接到自身（自环）' };
  }

  const sourceNode = nodes.find((n) => n.id === source);
  const targetNode = nodes.find((n) => n.id === target);
  if (!sourceNode || !targetNode) {
    return { valid: false, reason: '连线目标节点不存在' };
  }

  const sourceCategory = (sourceNode.data as any)?.category;
  const targetCategory = (targetNode.data as any)?.category;

  if (targetCategory === 'trigger') {
    return { valid: false, reason: '触发器只能作为工作流起点，不能接收上游连线' };
  }

  if (sourceCategory === 'end') {
    return { valid: false, reason: '结束输出节点为终点，不能再连接下游节点' };
  }

  const isDuplicate = edges.some(
    (e) =>
      e.source === source &&
      e.target === target &&
      (e.sourceHandle || null) === (sourceHandle || null) &&
      (e.targetHandle || null) === (targetHandle || null)
  );
  if (isDuplicate) {
    return { valid: false, reason: '这两个端口之间已经存在相同连线' };
  }

  const cyclePath = findCyclePath(nodes, edges, source, target);
  if (cyclePath) {
    return {
      valid: false,
      reason: `检测到闭环死循环（DAG 禁止成环）：${cyclePath.join(' → ')}`,
      cyclePath,
    };
  }

  return { valid: true };
}

/**
 * Kahn 算法拓扑排序。若存在环路则返回 hasCycle: true。
 */
export function topologicalSort(nodes: Node[], edges: Edge[]): {
  order: Node[];
  hasCycle: boolean;
} {
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  const nodeMap = new Map<string, Node>();

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    adjacency.set(n.id, []);
    nodeMap.set(n.id, n);
  }

  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) continue;
    adjacency.get(e.source)!.push(e.target);
    inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  const order: Node[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const node = nodeMap.get(id);
    if (node) order.push(node);

    for (const next of adjacency.get(id) || []) {
      const nextDeg = (inDegree.get(next) || 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  return {
    order,
    hasCycle: order.length !== nodes.length,
  };
}

/**
 * 计算某个节点所有可达的上游前置节点，供配置面板提供可视化变量插入器
 */
export function getUpstreamVariableGroups(
  nodeId: string,
  nodes: Node[],
  edges: Edge[]
): UpstreamVariableGroup[] {
  const reverseAdj = new Map<string, string[]>();
  for (const e of edges) {
    const list = reverseAdj.get(e.target) || [];
    list.push(e.source);
    reverseAdj.set(e.target, list);
  }

  const visited = new Set<string>();
  const queue = [...(reverseAdj.get(nodeId) || [])];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const prev of reverseAdj.get(cur) || []) {
      if (!visited.has(prev)) queue.push(prev);
    }
  }

  const groups: UpstreamVariableGroup[] = [];
  for (const n of nodes) {
    if (!visited.has(n.id)) continue;
    const data = (n.data || {}) as Record<string, any>;
    const cat = data.category || 'unknown';
    const label = data.label || n.id;

    let variables: { key: string; label: string; token: string }[] = [];
    if (cat === 'trigger') {
      variables = [
        { key: 'user_input', label: '用户输入内容', token: '{{user_input}}' },
        { key: 'biz_id', label: '调用业务线ID', token: `{{${n.id}.biz_id}}` },
        { key: 'timestamp', label: '触发时间戳', token: `{{${n.id}.timestamp}}` },
      ];
    } else if (cat === 'platform-ai') {
      const capType = data.capabilityType || 'text';
      if (capType === 'text') {
        variables = [
          { key: 'text', label: '模型生成文本', token: `{{${n.id}.text}}` },
          { key: 'usage_tokens', label: '消耗 Token 数', token: `{{${n.id}.usage_tokens}}` },
        ];
      } else if (capType === 'img') {
        variables = [
          { key: 'image_urls', label: '生成图片 URL 列表', token: `{{${n.id}.image_urls}}` },
          { key: 'revised_prompt', label: '扩写后提示词', token: `{{${n.id}.revised_prompt}}` },
        ];
      } else if (capType === 'audio') {
        variables = [{ key: 'audio_url', label: '合成音频文件 URL', token: `{{${n.id}.audio_url}}` }];
      } else {
        variables = [{ key: 'video_url', label: '生成视频文件 URL', token: `{{${n.id}.video_url}}` }];
      }
    } else if (cat === 'platform-app') {
      variables = [
        { key: 'output', label: '子应用返回结果', token: `{{${n.id}.output}}` },
        { key: 'task_id', label: '子应用任务 ID', token: `{{${n.id}.task_id}}` },
      ];
    } else if (cat === 'tool') {
      variables = [
        { key: 'status', label: 'HTTP/工具状态码', token: `{{${n.id}.status}}` },
        { key: 'body', label: '工具响应体', token: `{{${n.id}.body}}` },
      ];
    } else if (cat === 'data') {
      variables = [{ key: 'result', label: '转换后 JSON 数据', token: `{{${n.id}.result}}` }];
    } else if (cat === 'logic') {
      variables = [{ key: 'branch', label: '命中分支标识', token: `{{${n.id}.branch}}` }];
    }

    if (variables.length > 0) {
      groups.push({ nodeId: n.id, nodeLabel: label, category: cat, variables });
    }
  }

  return groups;
}

/**
 * 全图发布前 / 运行前静态诊断（Dify Checklist 级规范）
 */
export function validateWorkflowGraph(
  nodes: Node[],
  edges: Edge[],
  capabilities: AICapability[],
  simpleApps: SimpleApp[]
): GraphDiagnostic[] {
  const diagnostics: GraphDiagnostic[] = [];

  if (nodes.length === 0) {
    diagnostics.push({ id: 'empty', severity: 'error', message: '画布为空，请至少拖入触发器、处理节点和结束输出节点' });
    return diagnostics;
  }

  // 1. 触发器检查
  const triggers = nodes.filter((n) => (n.data as any)?.category === 'trigger');
  if (triggers.length === 0) {
    diagnostics.push({ id: 'no-trigger', severity: 'error', message: '缺少触发器起点节点（手动触发 / Webhook / 定时触发）' });
  } else if (triggers.length > 1) {
    diagnostics.push({ id: 'multi-trigger', severity: 'error', message: `检测到 ${triggers.length} 个触发器节点，单工作流仅允许保留 1 个起点` });
  }

  // 2. 结束节点检查
  const endNodes = nodes.filter((n) => (n.data as any)?.category === 'end');
  if (endNodes.length === 0) {
    diagnostics.push({ id: 'no-end', severity: 'warning', message: '建议添加一个「结束输出」节点以明确工作流最终返回字段' });
  }

  // 3. 环路检测
  const { hasCycle } = topologicalSort(nodes, edges);
  if (hasCycle) {
    diagnostics.push({ id: 'has-cycle', severity: 'error', message: '当前拓扑存在闭环死循环，请删除回边后再运行或上架' });
  }

  // 4. 连通性与孤立节点检测
  if (triggers.length === 1) {
    const reachable = new Set<string>();
    const queue = [triggers[0].id];
    const adj = new Map<string, string[]>();
    for (const e of edges) {
      const list = adj.get(e.source) || [];
      list.push(e.target);
      adj.set(e.source, list);
    }
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (reachable.has(cur)) continue;
      reachable.add(cur);
      for (const nxt of adj.get(cur) || []) {
        if (!reachable.has(nxt)) queue.push(nxt);
      }
    }

    for (const n of nodes) {
      if (!reachable.has(n.id)) {
        diagnostics.push({
          id: `orphan-${n.id}`,
          severity: 'error',
          nodeId: n.id,
          message: `节点「${(n.data as any)?.label || n.id}」未与触发器连通（孤立节点）`,
        });
      }
    }
  }

  // 5. 各节点参数完整性 & 上游变量作用域检查
  const capIds = new Set(capabilities.map((c) => c.id));
  const appIds = new Set(simpleApps.map((a) => a.id));

  for (const n of nodes) {
    const d = (n.data || {}) as Record<string, any>;
    const label = d.label || n.id;

    if (d.category === 'platform-ai') {
      if (!d.capabilityId || !capIds.has(d.capabilityId)) {
        diagnostics.push({
          id: `cap-missing-${n.id}`,
          severity: 'error',
          nodeId: n.id,
          message: `AI 节点「${label}」关联的能力无效或已被删除，请重新选择`,
        });
      }
      if (!d.promptTemplate || !String(d.promptTemplate).trim()) {
        diagnostics.push({
          id: `prompt-empty-${n.id}`,
          severity: 'warning',
          nodeId: n.id,
          message: `AI 节点「${label}」尚未填写提示词模板`,
        });
      }
    }

    if (d.category === 'platform-app') {
      if (!d.appId || !appIds.has(d.appId)) {
        diagnostics.push({
          id: `app-missing-${n.id}`,
          severity: 'error',
          nodeId: n.id,
          message: `子应用节点「${label}」绑定的应用不存在，请重新选择`,
        });
      }
    }

    if (d.category === 'logic' && d.nodeType === '条件分支') {
      if (!d.expression || !String(d.expression).trim()) {
        diagnostics.push({
          id: `cond-empty-${n.id}`,
          severity: 'error',
          nodeId: n.id,
          message: `条件分支节点「${label}」未配置判断表达式`,
        });
      }
      const outEdges = edges.filter((e) => e.source === n.id);
      if (outEdges.length < 2) {
        diagnostics.push({
          id: `cond-branches-${n.id}`,
          severity: 'warning',
          nodeId: n.id,
          message: `条件分支节点「${label}」建议同时连接「满足 (True)」和「否则 (False)」两条分支`,
        });
      }
    }

    if (d.category === 'trigger' && d.nodeType === '定时触发') {
      const cronParts = String(d.cron || '').trim().split(/\s+/).filter(Boolean);
      if (cronParts.length !== 5) {
        diagnostics.push({
          id: `cron-invalid-${n.id}`,
          severity: 'error',
          nodeId: n.id,
          message: `定时触发节点「${label}」需填写标准 5 段 Cron 表达式（如 0 9 * * 1-5）`,
        });
      }
    }

    // 检查模板中引用的 {{nodeId.field}} 是否真实来自上游
    const textToInspect = [d.promptTemplate, d.expression, d.inputMapping, d.outputMapping]
      .filter((x) => typeof x === 'string')
      .join(' ');
    const varMatches = [...textToInspect.matchAll(/\{\{\s*([a-zA-Z0-9_-]+)\.([a-zA-Z0-9_]+)\s*\}\}/g)];
    if (varMatches.length > 0) {
      const upstreamIds = new Set(getUpstreamVariableGroups(n.id, nodes, edges).map((g) => g.nodeId));
      for (const m of varMatches) {
        const refNodeId = m[1];
        if (!['sys', 'biz', 'env'].includes(refNodeId) && !upstreamIds.has(refNodeId)) {
          diagnostics.push({
            id: `var-scope-${n.id}-${refNodeId}`,
            severity: 'error',
            nodeId: n.id,
            message: `节点「${label}」引用了非上游节点变量 {{${refNodeId}.${m[2]}}}，请从合法上游节点选择`,
          });
        }
      }
    }
  }

  return diagnostics;
}
