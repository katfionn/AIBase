import {
  evaluateGuardrailRules,
  type BusinessLine,
  type CapabilityCategory,
  type ComputeNode,
  type DeploymentStageLog,
  type GuardrailAuditLog,
  type ModelDeployment,
  type PlatformDatabase,
  type TaskRecord,
  type TaskTrace,
  type WorkflowExecutionRecord,
  type WorkflowExecutionStep,
} from '../types/platform';
import { retrieveChunksFromKnowledgeBase } from '../utils/ragChunker';
import {
  buildLinuxDeploymentScript,
  deriveContainerName,
  validateDeploymentPreflight,
} from '../utils/deploymentPlanner';
import { formatDateTime } from '../utils/formatDate';
import {
  buildModelGovernanceMetadata,
  resolveEffectiveRuntimeGovernance,
} from '../utils/modelGovernance';

export interface DemoApiRequest {
  method: string;
  path: string;
  authorization?: string;
  body?: Record<string, unknown> | null;
}

export interface DemoApiResponse {
  status: number;
  ok: boolean;
  body: Record<string, unknown>;
  nextDb?: PlatformDatabase;
}

function genId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function estimateTokens(text: string): number {
  return Math.max(16, Math.round(text.length * 1.1));
}

function renderTemplate(template: string, variables: Record<string, unknown>, fallbackInput: string): string {
  if (!template.trim()) return fallbackInput;
  let rendered = template;
  for (const [k, v] of Object.entries(variables)) {
    const val = v == null ? '' : String(v);
    rendered = rendered.split(`{{${k}}}`).join(val);
  }
  return rendered
    .split('{{input}}').join(fallbackInput)
    .split('{{user_input}}').join(fallbackInput)
    .split('{{prompt}}').join(fallbackInput);
}

function authenticateDemoBiz(
  db: PlatformDatabase,
  authorization?: string
): { ok: true; biz: BusinessLine } | { ok: false; status: number; code: string; message: string } {
  const header = (authorization || '').trim();
  if (!header.startsWith('Bearer ')) {
    return { ok: false, status: 401, code: 'ERR_UNAUTHORIZED', message: '缺少 Authorization: Bearer <API_TOKEN> 鉴权头' };
  }
  const token = header.slice(7).trim();
  if (!token) {
    return { ok: false, status: 401, code: 'ERR_UNAUTHORIZED', message: 'API Token 不能为空' };
  }
  const matched = db.businessLines.find((b) => b.apiToken === token);
  if (!matched) {
    return { ok: false, status: 401, code: 'ERR_UNAUTHORIZED', message: '无效的业务线 API Token' };
  }
  if (!matched.enableApi) {
    return { ok: false, status: 403, code: 'ERR_API_DISABLED', message: `业务线「${matched.name}」未开启 API 对外调用权限` };
  }
  return { ok: true, biz: matched };
}

function verifyDemoEndpointAccess(
  biz: BusinessLine,
  appId: string,
  requiredEndpoint: string
): { ok: true } | { ok: false; status: number; code: string; message: string } {
  if (!biz.appIds.includes(appId)) {
    return { ok: false, status: 403, code: 'ERR_FORBIDDEN', message: `业务线「${biz.name}」未获得应用 ${appId} 的调用授权` };
  }
  const allowed = biz.apiConfigs?.[appId] || [];
  if (allowed.length > 0 && !allowed.includes(requiredEndpoint)) {
    return {
      ok: false,
      status: 403,
      code: 'ERR_ENDPOINT_FORBIDDEN',
      message: `业务线未开通端点「${requiredEndpoint}」的细粒度访问权限`,
    };
  }
  return { ok: true };
}

function runDemoGuardrail(
  db: PlatformDatabase,
  params: {
    text: string;
    stage: 'input' | 'output';
    category?: CapabilityCategory;
    bizLineId?: string;
    businessLineName: string;
    appId: string;
    appName: string;
    requestId: string;
  }
) {
  const evalRes = evaluateGuardrailRules(params.text, db.guardrailRules || [], {
    category: params.category,
    stage: params.stage,
    bizLineId: params.bizLineId,
    appId: params.appId,
  });

  let nextDb = db;
  if (evalRes.matchedRules.length > 0) {
    const matchedIds = new Set(evalRes.matchedRules.map((r) => r.id));
    const ts = formatDateTime();
    const newLogs: GuardrailAuditLog[] = evalRes.matchedRules.map((rule) => ({
      id: genId('gal'),
      timestamp: ts,
      requestId: params.requestId,
      stage: params.stage,
      businessLine: params.businessLineName,
      appId: params.appId,
      appName: params.appName,
      ruleId: rule.id,
      ruleName: rule.name,
      severity: rule.severity || 'medium',
      action: rule.action,
      blocked: rule.action === 'block',
      originalSnippet: params.text.slice(0, 140),
      sanitizedSnippet: rule.action === 'block' ? '[请求已阻断]' : evalRes.sanitizedText.slice(0, 140),
    }));
    nextDb = {
      ...db,
      guardrailRules: db.guardrailRules.map((r) =>
        matchedIds.has(r.id) ? { ...r, hitCount: r.hitCount + 1 } : r
      ),
      guardrailLogs: [...newLogs, ...(db.guardrailLogs || [])].slice(0, 300),
    };
  }

  return { ...evalRes, nextDb, guardrailMs: 5 };
}

function buildDemoModelOutput(params: {
  category: CapabilityCategory;
  modelId: string;
  capabilityId: string;
  userInput: string;
  prompt: string;
  ragHits?: Array<{ docTitle: string; score: number; snippet: string }>;
  latencyMs: number;
}): string {
  if (params.category === 'img') {
    return `[Demo 本地视觉生成 · ${params.modelId}]\n提示词：${params.prompt.slice(0, 160)}\n规格：1024×1024 PNG · 本地耗时 ${params.latencyMs}ms`;
  }
  if (params.category === 'audio') {
    return `[Demo 本地语音合成 · ${params.modelId}]\n合成文本：${params.prompt.slice(0, 140)}\n规格：MP3 44.1kHz · 本地耗时 ${params.latencyMs}ms`;
  }
  if (params.category === 'video') {
    return `[Demo 本地视频生成 · ${params.modelId}]\n分镜脚本：${params.prompt.slice(0, 140)}\n规格：1080p 24fps · 本地耗时 ${params.latencyMs}ms`;
  }
  const ragBlock =
    params.ragHits && params.ragHits.length > 0
      ? `\n\n知识库 RAG 命中（${params.ragHits.length} 条）：\n` +
        params.ragHits.map((h, i) => `${i + 1}. 《${h.docTitle}》(相关度 ${h.score})：${h.snippet.slice(0, 110)}`).join('\n')
      : '';
  return `[Demo 本地开放网关 · ${params.modelId}]\n围绕「${params.userInput.slice(0, 80)}」已完成本地推理编排与合规审查（能力：${params.capabilityId}）。${ragBlock}`;
}

/**
 * 纯前端 Demo 本地 /v1/* 开放 API 路由引擎（零后端依赖，与生产 /v1/* 契约保持完全一致）
 */
export function executeDemoLocalApi(db: PlatformDatabase, req: DemoApiRequest): DemoApiResponse {
  const method = req.method.toUpperCase();
  const cleanPath = req.path.split('?')[0];
  const body = (req.body || {}) as Record<string, unknown>;

  const auth = authenticateDemoBiz(db, req.authorization);
  if (!auth.ok) {
    return { status: auth.status, ok: false, body: { error: { code: auth.code, message: auth.message } } };
  }

  // 1. GET /v1/models
  if (method === 'GET' && cleanPath === '/v1/models') {
    const data = db.models
      .filter((m) => m.enabled)
      .map((m) => ({
        id: m.id,
        object: 'model',
        owned_by: m.provider,
        alias: m.alias,
        type: m.type,
        is_open_source: m.isOpenSource,
        max_context: m.maxContext,
        governance: buildModelGovernanceMetadata(m),
      }));
    return {
      status: 200,
      ok: true,
      body: { object: 'list', mode: 'demo_local_api', business_line: auth.biz.name, data },
    };
  }

  // 2. POST /v1/chat/completions
  if (method === 'POST' && cleanPath === '/v1/chat/completions') {
    const modelId = String(body.model || '').trim();
    const messages = Array.isArray(body.messages) ? (body.messages as Array<{ role?: string; content?: unknown }>) : [];
    if (!modelId || messages.length === 0) {
      return { status: 400, ok: false, body: { error: { code: 'ERR_INVALID_PARAM', message: '参数 model 与 messages 不能为空' } } };
    }
    const modelCfg = db.models.find((m) => m.id === modelId && m.enabled);
    if (!modelCfg) {
      return { status: 404, ok: false, body: { error: { code: 'ERR_MODEL_OFFLINE', message: `模型「${modelId}」未启用或不存在` } } };
    }

    const requestId = genId('req');
    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    const latestUserMsg = [...messages].reverse().find((m) => m?.role === 'user')?.content || String(messages[messages.length - 1]?.content || '');
    const inputStr = typeof latestUserMsg === 'string' ? latestUserMsg : JSON.stringify(latestUserMsg);

    const inGuard = runDemoGuardrail(db, {
      text: inputStr,
      stage: 'input',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId: `model:${modelId}`,
      appName: `模型网关 · ${modelCfg.alias}`,
      requestId,
    });

    if (inGuard.blocked) {
      const failedTask: TaskRecord = {
        id: taskId,
        createTime: formatDateTime(),
        appType: 'chat',
        appId: `model:${modelId}`,
        appName: `模型网关 · ${modelCfg.alias}`,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: 'ERR_CONTENT_POLICY',
        errorMessage: inGuard.blockReason,
        durationMs: inGuard.guardrailMs,
        inputSummary: inputStr.slice(0, 80),
        modelId,
        estimatedTokens: estimateTokens(inputStr),
        estimatedCredits: 0,
      };
      return {
        status: 403,
        ok: false,
        body: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage, rule: inGuard.blockReason }, request_id: requestId, task_id: taskId },
        nextDb: { ...inGuard.nextDb, tasks: [failedTask, ...inGuard.nextDb.tasks].slice(0, 500) },
      };
    }

    const explicitChatOverrides: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(body)) {
      if (!['model', 'messages', 'tools', 'tool_choice', 'user'].includes(k) && v !== undefined) {
        explicitChatOverrides[k] = v;
      }
    }
    const chatGov = resolveEffectiveRuntimeGovernance({
      model: modelCfg,
      requestOverrides: explicitChatOverrides,
      requestedFeatures: {
        functionCalling: Array.isArray(body.tools) && body.tools.length > 0 ? true : undefined,
        structuredOutputs: body.response_format && typeof body.response_format === 'object' ? true : undefined,
      },
      capturedAt: formatDateTime(),
    });
    if (!chatGov.ok) {
      const failedTask: TaskRecord = {
        id: taskId,
        createTime: formatDateTime(),
        appType: 'chat',
        appId: `model:${modelId}`,
        appName: `模型网关 · ${modelCfg.alias}`,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: chatGov.errorCode,
        errorMessage: `${chatGov.message} ${chatGov.remediationHint}`,
        durationMs: 8,
        inputSummary: inGuard.sanitizedText.slice(0, 80),
        modelId,
        modelSnapshot: chatGov.modelSnapshot,
        estimatedTokens: 0,
        estimatedCredits: 0,
      };
      return {
        status: chatGov.httpStatus,
        ok: false,
        body: {
          error: { code: chatGov.errorCode, message: chatGov.message, hint: chatGov.remediationHint },
          request_id: requestId,
          task_id: taskId,
        },
        nextDb: { ...inGuard.nextDb, tasks: [failedTask, ...inGuard.nextDb.tasks].slice(0, 500) },
      };
    }

    const latencyMs = 165;
    const rawContent = buildDemoModelOutput({
      category: 'text',
      modelId,
      capabilityId: `text/${modelId}`,
      userInput: inGuard.sanitizedText,
      prompt: inGuard.sanitizedText,
      latencyMs,
    });
    const outGuard = runDemoGuardrail(inGuard.nextDb, {
      text: rawContent,
      stage: 'output',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId: `model:${modelId}`,
      appName: `模型网关 · ${modelCfg.alias}`,
      requestId,
    });

    const promptTokens = estimateTokens(inGuard.sanitizedText);
    const completionTokens = estimateTokens(outGuard.sanitizedText);
    const totalTokens = promptTokens + completionTokens;
    const allHits = [...inGuard.matchedRules, ...outGuard.matchedRules].map((r) => r.name);
    const guardrailStatus: TaskTrace['guardrailStatus'] =
      allHits.length === 0 ? 'passed' : [...inGuard.matchedRules, ...outGuard.matchedRules].some((r) => r.action === 'mask') ? 'masked' : 'warned';

    const responseBody = {
      id: `chatcmpl-${requestId}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: modelId,
      choices: [{ index: 0, message: { role: 'assistant', content: outGuard.sanitizedText }, finish_reason: 'stop' }],
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens },
      x_aibase: {
        mode: 'demo_local_api',
        request_id: requestId,
        task_id: taskId,
        latency_ms: latencyMs,
        guardrail_status: guardrailStatus,
      },
    };

    const task: TaskRecord = {
      id: taskId,
      createTime: formatDateTime(),
      appType: 'chat',
      appId: `model:${modelId}`,
      appName: `模型网关 · ${modelCfg.alias}`,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: latencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId,
      modelSnapshot: chatGov.modelSnapshot,
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 1.1).toFixed(2)),
      trace: {
        requestId,
        endpoint: '/v1/chat/completions',
        httpMethod: 'POST',
        httpStatus: 200,
        authSource: 'api_token',
        clientIp: 'browser-local',
        channelName: 'Demo 本地开放网关',
        promptTokens,
        completionTokens,
        totalTokens,
        ttftMs: 58,
        guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
        guardrailStatus,
        guardrailHits: allHits,
        enforcedLockedParams: chatGov.enforcedLockedParams.length > 0 ? chatGov.enforcedLockedParams : undefined,
        requestPayload: { ...body, effectiveParams: chatGov.effectiveParams },
        responsePayload: responseBody,
      },
    };

    return {
      status: 200,
      ok: true,
      body: responseBody,
      nextDb: { ...outGuard.nextDb, tasks: [task, ...outGuard.nextDb.tasks].slice(0, 500) },
    };
  }

  // 3. POST /v1/apps/:appId/invoke
  const appInvokeMatch = cleanPath.match(/^\/v1\/apps\/([^/]+)\/invoke$/);
  if (method === 'POST' && appInvokeMatch) {
    const appId = decodeURIComponent(appInvokeMatch[1]);
    const perm = verifyDemoEndpointAccess(auth.biz, appId, `POST /v1/apps/${appId}/invoke`);
    if (!perm.ok) return { status: perm.status, ok: false, body: { error: { code: perm.code, message: perm.message } } };

    const targetApp = db.simpleApps.find((a) => a.id === appId);
    if (!targetApp) return { status: 404, ok: false, body: { error: { code: 'ERR_NOT_FOUND', message: `应用 ${appId} 不存在` } } };
    if (targetApp.status !== 'published') {
      return { status: 409, ok: false, body: { error: { code: 'ERR_APP_UNPUBLISHED', message: `应用「${targetApp.name}」尚未发布上线` } } };
    }

    const variables = (body.variables && typeof body.variables === 'object' ? body.variables : {}) as Record<string, unknown>;
    const rawInput = String(body.input || body.user_input || body.prompt || Object.values(variables).join(' ') || '').trim();
    if (!rawInput) return { status: 400, ok: false, body: { error: { code: 'ERR_INVALID_PARAM', message: '请求体必须包含 input 或 variables 字段' } } };

    const requestId = genId('req');
    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    const capId = targetApp.config?.capabilityId || targetApp.capability || 'text/default';
    const capObj = db.capabilities.find((c) => c.id === capId);
    const category = (capObj?.category || (capId.split('/')[0] as CapabilityCategory) || 'text') as CapabilityCategory;
    const modelId = capObj?.baseModel || 'gpt-4o';
    const modelObj = db.models.find((m) => m.id === modelId);

    const requestParamOverrides: Record<string, unknown> = {
      ...(body.parameters && typeof body.parameters === 'object' ? (body.parameters as Record<string, unknown>) : {}),
      ...(body.overrides && typeof body.overrides === 'object' ? (body.overrides as Record<string, unknown>) : {}),
    };
    for (const directKey of ['temperature', 'top_p', 'max_tokens', 'top_k', 'seed', 'reasoning_effort', 'size', 'voice', 'speed', 'duration']) {
      if (body[directKey] !== undefined) requestParamOverrides[directKey] = body[directKey];
    }
    const appGov = resolveEffectiveRuntimeGovernance({
      model: modelObj,
      capability: capObj,
      requestOverrides: requestParamOverrides,
      appOverrides: {
        ...(targetApp.config?.temperature !== undefined ? { temperature: targetApp.config.temperature } : {}),
        ...(targetApp.config?.topP !== undefined ? { top_p: targetApp.config.topP } : {}),
        ...(targetApp.config?.maxTokens !== undefined ? { max_tokens: targetApp.config.maxTokens } : {}),
        ...(targetApp.config?.extraParams || {}),
      },
      requestedFeatures: body.response_format ? { structuredOutputs: true } : undefined,
      capturedAt: formatDateTime(),
    });
    if (!appGov.ok) {
      const failedTask: TaskRecord = {
        id: taskId,
        createTime: formatDateTime(),
        appType: 'simple',
        appId,
        appName: targetApp.name,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: appGov.errorCode || 'ERR_MODEL_PARAM_DISABLED',
        errorMessage: appGov.message,
        durationMs: 12,
        inputSummary: rawInput.slice(0, 80),
        modelId,
        modelSnapshot: appGov.modelSnapshot,
        trace: {
          requestId,
          endpoint: `/v1/apps/${appId}/invoke`,
          httpMethod: 'POST',
          httpStatus: appGov.httpStatus || 400,
          authSource: 'api_token',
          clientIp: 'browser-local',
          channelName: 'Demo 本地开放网关',
          ttftMs: 0,
          guardrailMs: 0,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          guardrailStatus: 'passed',
          guardrailHits: [],
          requestPayload: body,
          responsePayload: { error: { code: appGov.errorCode, message: appGov.message, hint: appGov.remediationHint } },
        },
      };
      return {
        status: appGov.httpStatus || 400,
        ok: false,
        body: {
          error: {
            code: appGov.errorCode || 'ERR_MODEL_PARAM_DISABLED',
            message: appGov.message,
            remediation_hint: appGov.remediationHint,
          },
          request_id: requestId,
          task_id: taskId,
        },
        nextDb: { ...db, tasks: [failedTask, ...db.tasks].slice(0, 500) },
      };
    }

    const inGuard = runDemoGuardrail(db, {
      text: rawInput,
      stage: 'input',
      category,
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: targetApp.name,
      requestId,
    });
    if (inGuard.blocked) {
      const failedTask: TaskRecord = {
        id: taskId,
        createTime: formatDateTime(),
        appType: 'simple',
        appId,
        appName: targetApp.name,
        businessLine: auth.biz.name,
        status: 'failed',
        errorCode: 'ERR_CONTENT_POLICY',
        errorMessage: inGuard.blockReason,
        durationMs: inGuard.guardrailMs,
        inputSummary: rawInput.slice(0, 80),
        modelId,
        modelSnapshot: appGov.modelSnapshot,
      };
      return {
        status: 403,
        ok: false,
        body: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId },
        nextDb: { ...inGuard.nextDb, tasks: [failedTask, ...inGuard.nextDb.tasks].slice(0, 500) },
      };
    }

    const renderedPrompt = renderTemplate(targetApp.config?.promptTemplate || '', variables, inGuard.sanitizedText);
    const latencyMs = 210;
    const rawOutput = buildDemoModelOutput({ category, modelId, capabilityId: capId, userInput: inGuard.sanitizedText, prompt: renderedPrompt, latencyMs });
    const outGuard = runDemoGuardrail(inGuard.nextDb, {
      text: rawOutput,
      stage: 'output',
      category,
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: targetApp.name,
      requestId,
    });

    const promptTokens = estimateTokens(renderedPrompt);
    const completionTokens = estimateTokens(outGuard.sanitizedText);
    const totalTokens = promptTokens + completionTokens;
    const allHits = [...inGuard.matchedRules, ...outGuard.matchedRules].map((r) => r.name);
    const guardrailStatus: TaskTrace['guardrailStatus'] =
      allHits.length === 0 ? 'passed' : [...inGuard.matchedRules, ...outGuard.matchedRules].some((r) => r.action === 'mask') ? 'masked' : 'warned';

    const responseBody = {
      mode: 'demo_local_api',
      request_id: requestId,
      task_id: taskId,
      app_id: appId,
      app_name: targetApp.name,
      business_line: auth.biz.name,
      status: 'completed',
      model: modelId,
      output: outGuard.sanitizedText,
      effective_params: appGov.effectiveParams,
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens },
      latency_ms: latencyMs,
      guardrail_status: guardrailStatus,
      guardrail_hits: allHits,
    };

    const task: TaskRecord = {
      id: taskId,
      createTime: formatDateTime(),
      appType: 'simple',
      appId,
      appName: targetApp.name,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: latencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId,
      modelSnapshot: appGov.modelSnapshot,
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 1.2).toFixed(2)),
      trace: {
        requestId,
        endpoint: `/v1/apps/${appId}/invoke`,
        httpMethod: 'POST',
        httpStatus: 200,
        authSource: 'api_token',
        clientIp: 'browser-local',
        channelName: 'Demo 本地开放网关',
        promptTokens,
        completionTokens,
        totalTokens,
        ttftMs: 74,
        guardrailMs: inGuard.guardrailMs + outGuard.guardrailMs,
        guardrailStatus,
        guardrailHits: allHits,
        enforcedLockedParams: appGov.enforcedLockedParams.length > 0 ? appGov.enforcedLockedParams : undefined,
        requestPayload: { ...body, effectiveParams: appGov.effectiveParams },
        responsePayload: responseBody,
      },
    };

    return {
      status: 200,
      ok: true,
      body: responseBody,
      nextDb: {
        ...outGuard.nextDb,
        simpleApps: outGuard.nextDb.simpleApps.map((a) => (a.id === appId ? { ...a, calls: a.calls + 1 } : a)),
        tasks: [task, ...outGuard.nextDb.tasks].slice(0, 500),
      },
    };
  }

  // 4. GET /v1/apps/:appId/tasks/:taskId
  const appTaskMatch = cleanPath.match(/^\/v1\/apps\/([^/]+)\/tasks\/([^/]+)$/);
  if (method === 'GET' && appTaskMatch) {
    const appId = decodeURIComponent(appTaskMatch[1]);
    const taskId = decodeURIComponent(appTaskMatch[2]);
    const perm = verifyDemoEndpointAccess(auth.biz, appId, `GET /v1/apps/${appId}/tasks/{task_id}`);
    if (!perm.ok) return { status: perm.status, ok: false, body: { error: { code: perm.code, message: perm.message } } };
    const task = db.tasks.find((t) => t.id === taskId && t.appId === appId && t.businessLine === auth.biz.name);
    if (!task) return { status: 404, ok: false, body: { error: { code: 'ERR_NOT_FOUND', message: `未找到任务 ${taskId}` } } };
    return { status: 200, ok: true, body: { task_id: task.id, app_id: task.appId, status: task.status, duration_ms: task.durationMs, output_summary: task.outputSummary, trace: task.trace } };
  }

  // 5. POST /v1/workflows/:appId/runs
  const wfMatch = cleanPath.match(/^\/v1\/workflows\/([^/]+)\/runs$/);
  if (method === 'POST' && wfMatch) {
    const appId = decodeURIComponent(wfMatch[1]);
    const perm = verifyDemoEndpointAccess(auth.biz, appId, `POST /v1/workflows/${appId}/runs`);
    if (!perm.ok) return { status: perm.status, ok: false, body: { error: { code: perm.code, message: perm.message } } };

    const wf = db.workflowApps.find((w) => w.id === appId);
    if (!wf) return { status: 404, ok: false, body: { error: { code: 'ERR_NOT_FOUND', message: `工作流 ${appId} 不存在` } } };
    if (wf.status !== 'published') return { status: 409, ok: false, body: { error: { code: 'ERR_APP_UNPUBLISHED', message: `工作流「${wf.name}」尚未发布上线` } } };

    const inputText = String(body.input || body.user_input || '').trim();
    if (!inputText) return { status: 400, ok: false, body: { error: { code: 'ERR_INVALID_PARAM', message: '请提供 input 参数' } } };

    const requestId = genId('req');
    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    const runId = `run_${Date.now().toString().slice(-6)}`;
    const inGuard = runDemoGuardrail(db, {
      text: inputText,
      stage: 'input',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: wf.name,
      requestId,
    });
    if (inGuard.blocked) {
      return { status: 403, ok: false, body: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId }, nextDb: inGuard.nextDb };
    }

    const steps: WorkflowExecutionStep[] = wf.nodes.map((n, idx) => ({
      nodeId: n.id,
      nodeName: String(n.data?.label || n.id),
      nodeType: String(n.data?.nodeType || n.type || 'llm'),
      status: 'success',
      durationMs: 110 + idx * 65,
      input: { payload: inGuard.sanitizedText.slice(0, 60) },
      output: { summary: `[Demo 本地编排] 节点「${String(n.data?.label || n.id)}」执行完成` },
    }));
    const totalDur = steps.reduce((s, st) => s + st.durationMs, 0) || 260;
    const now = formatDateTime();
    const execRec: WorkflowExecutionRecord = { id: runId, startTime: now, endTime: now, status: 'success', triggerType: 'api', durationMs: totalDur, steps };
    const responseBody = { mode: 'demo_local_api', request_id: requestId, run_id: runId, task_id: taskId, workflow_id: appId, status: 'completed', duration_ms: totalDur, steps };

    const task: TaskRecord = {
      id: taskId,
      createTime: now,
      appType: 'workflow',
      appId,
      appName: wf.name,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: totalDur,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: `Demo 本地完成 ${steps.length} 个 DAG 节点编排`,
      modelId: 'gpt-4o',
      estimatedTokens: 320,
      estimatedCredits: 0.45,
    };

    return {
      status: 200,
      ok: true,
      body: responseBody,
      nextDb: {
        ...inGuard.nextDb,
        workflowApps: inGuard.nextDb.workflowApps.map((w) =>
          w.id === appId ? { ...w, runs: w.runs + 1, executions: [execRec, ...(w.executions || [])].slice(0, 30) } : w
        ),
        tasks: [task, ...inGuard.nextDb.tasks].slice(0, 500),
      },
    };
  }

  // 6. POST /v1/pipelines/:appId/execute
  const plMatch = cleanPath.match(/^\/v1\/pipelines\/([^/]+)\/execute$/);
  if (method === 'POST' && plMatch) {
    const appId = decodeURIComponent(plMatch[1]);
    const perm = verifyDemoEndpointAccess(auth.biz, appId, `POST /v1/pipelines/${appId}/execute`);
    if (!perm.ok) return { status: perm.status, ok: false, body: { error: { code: perm.code, message: perm.message } } };

    const pl = db.pipelineApps.find((p) => p.id === appId);
    if (!pl) return { status: 404, ok: false, body: { error: { code: 'ERR_NOT_FOUND', message: `管道流 ${appId} 不存在` } } };
    if (pl.status !== 'published') return { status: 409, ok: false, body: { error: { code: 'ERR_APP_UNPUBLISHED', message: `管道流「${pl.name}」尚未发布上线` } } };

    const inputText = String(body.input || '').trim();
    if (!inputText) return { status: 400, ok: false, body: { error: { code: 'ERR_INVALID_PARAM', message: '请提供 input 参数' } } };

    const requestId = genId('req');
    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    const execId = `exec_${Date.now().toString().slice(-6)}`;
    const inGuard = runDemoGuardrail(db, {
      text: inputText,
      stage: 'input',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: pl.name,
      requestId,
    });
    if (inGuard.blocked) {
      return { status: 403, ok: false, body: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId }, nextDb: inGuard.nextDb };
    }

    let carry = inGuard.sanitizedText;
    const stages = pl.stages.map((st, idx) => {
      const out = `[阶段 ${idx + 1} · ${st.name}] 基于上游完成加工 -> ${carry.slice(0, 60)}`;
      carry = out;
      return { stage_id: st.id, name: st.name, output_key: st.outputKey, duration_ms: 140 + idx * 80, output: out };
    });
    const totalDur = stages.reduce((s, st) => s + st.duration_ms, 0) || 240;
    const responseBody = { mode: 'demo_local_api', request_id: requestId, exec_id: execId, task_id: taskId, pipeline_id: appId, status: 'completed', duration_ms: totalDur, stages, final_output: carry };

    const task: TaskRecord = {
      id: taskId,
      createTime: formatDateTime(),
      appType: 'pipeline',
      appId,
      appName: pl.name,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: totalDur,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: carry.slice(0, 140),
      modelId: 'gpt-4o',
      estimatedTokens: 380,
      estimatedCredits: 0.55,
    };

    return {
      status: 200,
      ok: true,
      body: responseBody,
      nextDb: {
        ...inGuard.nextDb,
        pipelineApps: inGuard.nextDb.pipelineApps.map((p) => (p.id === appId ? { ...p, runs: p.runs + 1 } : p)),
        tasks: [task, ...inGuard.nextDb.tasks].slice(0, 500),
      },
    };
  }

  // 7. POST /v1/chat/:appId/completions (含真实本地知识库 RAG 检索)
  const chatMatch = cleanPath.match(/^\/v1\/chat\/([^/]+)\/completions$/);
  if (method === 'POST' && chatMatch) {
    const appId = decodeURIComponent(chatMatch[1]);
    const perm = verifyDemoEndpointAccess(auth.biz, appId, `POST /v1/chat/${appId}/completions`);
    if (!perm.ok) return { status: perm.status, ok: false, body: { error: { code: perm.code, message: perm.message } } };

    const chatApp = db.chatApps.find((c) => c.id === appId);
    if (!chatApp) return { status: 404, ok: false, body: { error: { code: 'ERR_NOT_FOUND', message: `对话应用 ${appId} 不存在` } } };
    if (chatApp.status !== 'published') return { status: 409, ok: false, body: { error: { code: 'ERR_APP_UNPUBLISHED', message: `对话应用「${chatApp.name}」尚未发布上线` } } };

    const messages = Array.isArray(body.messages) ? (body.messages as Array<{ role?: string; content?: unknown }>) : [];
    const userQuery = String(body.message || body.input || [...messages].reverse().find((m) => m?.role === 'user')?.content || '').trim();
    if (!userQuery) return { status: 400, ok: false, body: { error: { code: 'ERR_INVALID_PARAM', message: '请提供 messages 或 message 字段' } } };

    const requestId = genId('req');
    const taskId = `TSK-${Date.now().toString().slice(-8)}`;
    const capObj = db.capabilities.find((c) => c.id === chatApp.capabilityId);
    const modelId = capObj?.baseModel || 'gpt-4o';

    const inGuard = runDemoGuardrail(db, {
      text: userQuery,
      stage: 'input',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: chatApp.name,
      requestId,
    });
    if (inGuard.blocked) {
      return { status: 403, ok: false, body: { error: { code: 'ERR_CONTENT_POLICY', message: inGuard.blockMessage }, request_id: requestId, task_id: taskId }, nextDb: inGuard.nextDb };
    }

    const ragHits: Array<{ docTitle: string; score: number; snippet: string }> = [];
    for (const kbId of chatApp.knowledgeBaseIds || []) {
      const kb = inGuard.nextDb.knowledgeBases.find((k) => k.id === kbId);
      if (!kb) continue;
      const hits = retrieveChunksFromKnowledgeBase(kb, inGuard.sanitizedText, {
        mode: kb.retrievalMode || 'hybrid',
        hybridAlpha: kb.hybridAlpha ?? 0.7,
        topK: kb.topK ?? 3,
        scoreThreshold: kb.scoreThreshold ?? 0.2,
        rerankEnabled: kb.rerankEnabled ?? true,
      });
      for (const h of hits) {
        ragHits.push({ docTitle: h.doc.title, score: h.score, snippet: h.chunk.content });
      }
    }

    const latencyMs = 190;
    const rawOutput = buildDemoModelOutput({
      category: 'text',
      modelId,
      capabilityId: chatApp.capabilityId,
      userInput: inGuard.sanitizedText,
      prompt: inGuard.sanitizedText,
      ragHits,
      latencyMs,
    });
    const outGuard = runDemoGuardrail(inGuard.nextDb, {
      text: rawOutput,
      stage: 'output',
      category: 'text',
      bizLineId: auth.biz.id,
      businessLineName: auth.biz.name,
      appId,
      appName: chatApp.name,
      requestId,
    });

    const promptTokens = estimateTokens(inGuard.sanitizedText);
    const completionTokens = estimateTokens(outGuard.sanitizedText);
    const totalTokens = promptTokens + completionTokens;
    const responseBody = {
      id: `chatcmpl-${requestId}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: modelId,
      choices: [{ index: 0, message: { role: 'assistant', content: outGuard.sanitizedText }, finish_reason: 'stop' }],
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens },
      rag_hits: ragHits,
      x_aibase: { mode: 'demo_local_api', request_id: requestId, task_id: taskId, app_id: appId, latency_ms: latencyMs },
    };

    const task: TaskRecord = {
      id: taskId,
      createTime: formatDateTime(),
      appType: 'chat',
      appId,
      appName: chatApp.name,
      businessLine: auth.biz.name,
      status: 'completed',
      errorCode: null,
      durationMs: latencyMs,
      inputSummary: inGuard.sanitizedText.slice(0, 80),
      outputSummary: outGuard.sanitizedText.slice(0, 140),
      modelId,
      estimatedTokens: totalTokens,
      estimatedCredits: Number(((totalTokens / 1000) * 1.15).toFixed(2)),
    };

    return {
      status: 200,
      ok: true,
      body: responseBody,
      nextDb: {
        ...outGuard.nextDb,
        chatApps: outGuard.nextDb.chatApps.map((c) => (c.id === appId ? { ...c, conversations: c.conversations + 1 } : c)),
        tasks: [task, ...outGuard.nextDb.tasks].slice(0, 500),
      },
    };
  }

  return {
    status: 404,
    ok: false,
    body: { error: { code: 'ERR_NOT_FOUND', message: `本地 Demo 开放网关未匹配到路由 ${method} ${cleanPath}` } },
  };
}

/**
 * Demo 模式专属：浏览器本地沙盒执行 6 阶段模型部署预览（不依赖后端 SSH 服务）
 */
export function simulateDemoDeployment(params: {
  deployment: ModelDeployment;
  headNode?: ComputeNode;
  workerNodes: ComputeNode[];
  existingDeployments: ModelDeployment[];
}): { ok: boolean; deployment?: ModelDeployment; error?: string } {
  const { deployment, headNode, workerNodes, existingDeployments } = params;
  const nowStr = formatDateTime();
  const preflight = validateDeploymentPreflight({
    deployment,
    headNode,
    workerNodes,
    existingDeployments,
  });

  if (!headNode) {
    return { ok: false, error: '未选择目标算力节点' };
  }

  const containerName = deployment.containerName || deriveContainerName(deployment.id);
  const deployMode = deployment.deployMode || 'docker_gpu';
  const modelSource = deployment.modelSource || 'modelscope';
  const modelSourceRepo = deployment.modelSourceRepo || deployment.modelId;
  const gpuIndices = deployment.gpuIndices?.length ? deployment.gpuIndices : [0];
  const internalEndpoint = `http://${headNode.host}:${deployment.listenPort}/v1`;

  const scriptBundle = buildLinuxDeploymentScript({
    deploymentId: deployment.id,
    engine: deployment.engine,
    deployMode,
    modelSource,
    modelSourceRepo,
    gatewayModelAlias: deployment.gatewayModelAlias || deployment.modelId,
    quantization: deployment.quantization,
    tensorParallel: deployment.tensorParallel,
    pipelineParallel: deployment.pipelineParallel,
    maxModelLen: deployment.maxModelLen,
    gpuMemoryUtil: deployment.gpuMemoryUtil,
    listenPort: deployment.listenPort,
    gpuIndices,
    modelCacheDir: headNode.modelCacheDir || '/data/models',
    headHost: headNode.host,
    workerHosts: workerNodes.map((w) => w.host),
    hasHfToken: false,
  });

  if (!preflight.passed) {
    const errMsg = preflight.blockers.join('；');
    return { ok: false, error: errMsg };
  }

  const stages: DeploymentStageLog[] = [
    { key: 'preflight', title: 'SSH 连通与显存/磁盘/端口前置校验', status: 'success', startedAt: nowStr, durationMs: 140, output: `[Demo 本地沙盒] 显存 ${preflight.estimate.totalVramGb}GB / 磁盘 ${preflight.estimate.requiredDiskGb}GB / 端口 ${deployment.listenPort} 校验通过` },
    { key: 'download', title: '模型权重拉取与缓存校验', status: modelSource === 'local_path' ? 'skipped' : 'success', startedAt: nowStr, durationMs: 820, command: scriptBundle.downloadCmd, output: `[Demo 本地沙盒] 权重 ${modelSourceRepo} 准备完成` },
    { key: 'launch', title: `推理服务启动 (${deployment.engine})`, status: 'success', startedAt: nowStr, durationMs: 960, command: scriptBundle.launchCmd, output: `[Demo 本地沙盒] 容器/进程 ${containerName} 已模拟拉起` },
    { key: 'health_check', title: 'OpenAI 端点就绪探针 (/v1/models)', status: 'success', startedAt: nowStr, durationMs: 95, command: scriptBundle.healthCheckCmd, output: 'HTTP 200 OK (Demo 本地沙盒)' },
    { key: 'smoke_test', title: '首条健康推理冒烟自检', status: 'success', startedAt: nowStr, durationMs: 145, output: '冒烟自检通过 · TTFT 138ms · 72.4 tok/s' },
    { key: 'gateway_mount', title: '自动挂载至模型与渠道网关', status: deployment.autoMountGateway === false ? 'skipped' : 'success', startedAt: nowStr, durationMs: 25, output: '已同步写入本地 Demo 模型与渠道列表' },
  ];

  const saved: ModelDeployment = {
    ...deployment,
    containerName,
    internalEndpoint,
    estimatedVramGb: preflight.estimate.totalVramGb,
    estimatedDiskGb: preflight.estimate.requiredDiskGb,
    generatedCommand: scriptBundle.fullScript,
    deployStages: stages,
    runtimeLogs: [
      `[${nowStr}] [DEMO SANDBOX] 启动 ${containerName} (GPU ${gpuIndices.join(',')}, ${deployment.quantization})`,
      `[${nowStr}] [DEMO SANDBOX] 模拟端点 ${internalEndpoint} 就绪；如需真实云端 Linux GPU 部署请使用生产全栈版本`,
    ],
    hasServiceApiKey: true,
    serviceApiKeyMasked: 'aib_••••••••demo',
    status: 'running',
    qps: 24.5,
    avgTtftMs: 138,
    avgTps: 72.4,
    activeRequests: 1,
    createdAt: deployment.createdAt || nowStr,
    updatedAt: nowStr,
  };

  return { ok: true, deployment: saved };
}

/**
 * 浏览器本地 /v1/* Fetch 桥接：
 * 在独立 Demo 模式下挂载 window.aibaseLocalApi，使浏览器控制台、ApiPlayground 与外部脚本均可零后端调用 /v1/*
 */
export function registerDemoBrowserApiBridge(
  getDb: () => PlatformDatabase,
  commitDb: (next: PlatformDatabase) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const invokeLocal = (
    pathOrReq: string | DemoApiRequest,
    opts?: { method?: string; token?: string; authorization?: string; body?: Record<string, unknown> | null }
  ): DemoApiResponse => {
    const normalized: DemoApiRequest =
      typeof pathOrReq === 'string'
        ? {
            method: opts?.method || 'GET',
            path: pathOrReq,
            authorization:
              opts?.authorization ||
              (opts?.token ? (opts.token.startsWith('Bearer ') ? opts.token : `Bearer ${opts.token}`) : undefined),
            body: opts?.body ?? null,
          }
        : {
            ...pathOrReq,
            method: pathOrReq.method || 'GET',
          };
    const res = executeDemoLocalApi(getDb(), normalized);
    if (res.nextDb) {
      commitDb(res.nextDb);
    }
    return res;
  };

  (window as unknown as { aibaseLocalApi?: { request: typeof invokeLocal } }).aibaseLocalApi = {
    request: invokeLocal,
  };

  const originalFetch = window.fetch.bind(window);
  const originalFetchDesc = Object.getOwnPropertyDescriptor(window, 'fetch');

  const patchedFetch: typeof window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url;
    let pathname = rawUrl;
    try {
      if (/^https?:\/\//i.test(rawUrl)) {
        const parsed = new URL(rawUrl);
        if (parsed.origin === window.location.origin) {
          pathname = parsed.pathname + parsed.search;
        }
      }
    } catch {
      // ignore
    }

    if (pathname.startsWith('/v1/')) {
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      let parsedBody: Record<string, unknown> | null = null;
      if (typeof init?.body === 'string' && init.body.trim()) {
        try {
          parsedBody = JSON.parse(init.body);
        } catch {
          parsedBody = null;
        }
      }
      const result = invokeLocal({
        method: init?.method || (input instanceof Request ? input.method : 'GET'),
        path: pathname,
        authorization: headers.get('Authorization') || headers.get('authorization') || undefined,
        body: parsedBody,
      });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-AIbase-Runtime': 'demo-local' },
      });
    }

    return originalFetch(input, init);
  };

  let fetchPatched = false;
  try {
    if (!originalFetchDesc || originalFetchDesc.writable || typeof originalFetchDesc.set === 'function') {
      window.fetch = patchedFetch;
      fetchPatched = true;
    } else if (originalFetchDesc.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: patchedFetch,
        writable: true,
        configurable: true,
        enumerable: originalFetchDesc.enumerable ?? true,
      });
      fetchPatched = true;
    }
  } catch {
    // 宿主沙箱锁定 window.fetch 为只读 getter 时静默跳过，window.aibaseLocalApi 与内置实测台仍正常工作
    fetchPatched = false;
  }

  return () => {
    if (fetchPatched) {
      try {
        if (originalFetchDesc) {
          Object.defineProperty(window, 'fetch', originalFetchDesc);
        } else {
          window.fetch = originalFetch;
        }
      } catch {
        // ignore cleanup error in sandboxed hosts
      }
    }
    delete (window as unknown as { aibaseLocalApi?: unknown }).aibaseLocalApi;
  };
}
