// AI 配置（契约 F5.1：Base URL / 模型 / Key 可配置；默认 DeepSeek）
// Key 走 Windows 凭据管理器（C2 secret_save/secret_load），不落设置表、不写日志。

import { invoke } from '@tauri-apps/api/core';
import { getSetting, setSetting } from '@/app/shell-api';

export const AI_DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
export const AI_DEFAULT_MODEL = 'deepseek-chat';

// P1：服务商预设——选中即自动填好 Base URL 与模型，Key 获取入口一键直达；
// 「自定义 / 本地模型」保留手动编辑（如 Ollama 等 OpenAI 兼容端点）
export interface AiProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  keyUrl: string;
}

export const AI_PROVIDERS: AiProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek（默认）',
    baseUrl: AI_DEFAULT_BASE_URL,
    model: AI_DEFAULT_MODEL,
    keyUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  { id: 'custom', name: '自定义 / 本地模型', baseUrl: '', model: '', keyUrl: '' },
];
const KEY_BASE_URL = 'ai.baseUrl';
const KEY_MODEL = 'ai.model';
const KEY_TEMPERATURE = 'ai.temperature';
const SECRET_NAME = 'ai.apiKey';

export interface AiConfig {
  baseUrl: string;
  model: string;
  temperature: number;
  hasKey: boolean;
}

export async function loadAiConfig(): Promise<AiConfig> {
  const baseUrl = (await getSetting(KEY_BASE_URL)) || AI_DEFAULT_BASE_URL;
  const model = (await getSetting(KEY_MODEL)) || AI_DEFAULT_MODEL;
  const temperature = Number((await getSetting(KEY_TEMPERATURE)) ?? '0.3') || 0.3;
  const key = await secretLoad();
  return { baseUrl, model, temperature, hasKey: Boolean(key) };
}

export async function saveAiConfig(input: {
  baseUrl?: string;
  model?: string;
  temperature?: number;
}): Promise<void> {
  if (input.baseUrl !== undefined) await setSetting(KEY_BASE_URL, input.baseUrl.trim());
  if (input.model !== undefined) await setSetting(KEY_MODEL, input.model.trim());
  if (input.temperature !== undefined) {
    await setSetting(KEY_TEMPERATURE, String(input.temperature));
  }
}

export async function secretSave(value: string): Promise<void> {
  await invoke('secret_save', { name: SECRET_NAME, value });
}

export async function secretLoad(): Promise<string | null> {
  try {
    return await invoke<string | null>('secret_load', { name: SECRET_NAME });
  } catch {
    return null; // Rust 未就绪时按未配置处理（浏览器调试场景）
  }
}

/** 掩码显示：仅保留后 4 位（契约 F5.1：界面上不完整回显） */
export function maskKey(key: string): string {
  if (key.length <= 4) return '****';
  return `****${key.slice(-4)}`;
}
