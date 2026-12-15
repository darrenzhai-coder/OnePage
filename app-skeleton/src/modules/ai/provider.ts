// OpenAI 兼容 Provider 适配层（契约 F5.1：OpenAI 兼容协议、可配置 baseURL/model、流式输出）
// 网络请求走 tauri-plugin-http（桌面端无 CORS 限制；除 AI 外功能全离线）。

import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { loadAiConfig, secretLoad } from './ai-config';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  content: string;
  totalTokens?: number;
  elapsedMs: number;
}

export class AiError extends Error {
  constructor(
    public code: 'NO_KEY' | 'NETWORK' | 'HTTP' | 'BAD_RESPONSE',
    message: string,
  ) {
    super(message);
  }
}

const MAX_ATTEMPTS = 2; // 任务书 C3-6：请求失败重试一次；4xx（鉴权/参数错误）不重试
const RETRY_DELAY_MS = 800;

async function request(body: Record<string, unknown>): Promise<Response> {
  const config = await loadAiConfig();
  const key = await secretLoad();
  if (!key) throw new AiError('NO_KEY', '未配置 API Key');

  const url = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  let lastError: AiError | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await tauriFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: config.temperature,
          ...body,
        }),
      });
    } catch (e) {
      lastError = new AiError('NETWORK', `网络请求失败：${String(e)}`);
    }
    if (!lastError) {
      const res2 = res!;
      if (res2.ok) return res2;
      const text = await res2.text().catch(() => '');
      lastError = new AiError('HTTP', `AI 服务返回 ${res2.status}：${text.slice(0, 200)}`);
      if (res2.status >= 400 && res2.status < 500) break; // 4xx 不重试
    }
    if (attempt < MAX_ATTEMPTS) {
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    }
  }
  throw lastError;
}

/** 非流式对话（JSON 模式可选） */
export async function chatCompletion(
  messages: ChatMessage[],
  opts: { json?: boolean } = {},
): Promise<ChatResult> {
  const start = Date.now();
  const res = await request({
    messages,
    stream: false,
    ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
  });
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { total_tokens?: number };
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new AiError('BAD_RESPONSE', 'AI 返回结构异常');
  }
  return { content, totalTokens: data.usage?.total_tokens, elapsedMs: Date.now() - start };
}

/** 流式对话：逐段回调；运行环境不支持流式时自动降级为整段返回（F5.1 流式输出 + 降级） */
export async function chatCompletionStream(
  messages: ChatMessage[],
  onDelta: (text: string) => void,
): Promise<ChatResult> {
  const start = Date.now();
  const res = await request({ messages, stream: true });
  if (!res.body) {
    // 降级：无流式 body 时按非流式重试
    return chatCompletion(messages);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const json = JSON.parse(payload) as {
          choices?: { delta?: { content?: string } }[];
        };
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) {
          full += delta;
          onDelta(full);
        }
      } catch {
        // 半行 JSON 留给下一段缓冲
      }
    }
  }
  return { content: full, elapsedMs: Date.now() - start };
}
