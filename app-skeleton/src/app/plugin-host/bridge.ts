// 宿主 ↔ 插件 postMessage 数据桥（契约 plugin-protocol-v0.md）
// 权限白名单：越权请求返回 error；数据经 repo-port（hhy repository 就位后自动接管）。

import type { PluginManifest, TaskFilter, TaskInput } from '@contracts/types';
import { repoPort } from '../repo-port';
import { setSettingValue } from '../settings-port';

export interface PluginRequest {
  type: 'ready' | 'request' | 'setSize' | 'notify';
  payload?: {
    requestId?: string;
    api?: string;
    args?: unknown[];
    w?: number;
    h?: number;
    level?: string;
    message?: string;
  };
}

interface BridgeOptions {
  manifest: PluginManifest;
  iframeWindow: Window;
  onNotify?: (level: string, message: string) => void;
  onSetSize?: (w: number, h: number) => void;
}

type ApiHandler = (args: unknown[]) => Promise<unknown>;

function buildApiTable(manifest: PluginManifest): Record<string, ApiHandler> {
  const has = (p: string) => manifest.permissions.includes(p as never);
  const table: Record<string, ApiHandler> = {};

  if (has('task:read')) {
    table.getTasks = async (args) => repoPort.getTasks(args[0] as TaskFilter | undefined);
  }
  if (has('task:write')) {
    table.createTask = async (args) => repoPort.createTask(args[0] as TaskInput);
    table.updateTask = async (args) =>
      repoPort.updateTask(String(args[0]), (args[1] ?? {}) as Record<string, unknown>);
  }
  if (has('semester:read')) {
    table.getSemesters = async () => repoPort.getSemesters();
  }
  if (has('semester:read') || has('course:read')) {
    table.getCourses = async () => repoPort.getCourses();
  }
  if (has('stats:read')) {
    table.getStats = async () => {
      throw new Error('STATS_NOT_IMPLEMENTED: 统计接口待 D1 提供');
    };
  }
  if (has('settings:write')) {
    // 仅插件命名空间：强制前缀，禁止写其他模块设置
    table.setSetting = async (args) => {
      const key = String(args[0]);
      await setSettingValue(`plugin.${manifest.id}.${key}`, String(args[1] ?? ''));
      return true;
    };
  }
  return table;
}

export function attachPluginBridge({ manifest, iframeWindow, onNotify, onSetSize }: BridgeOptions) {
  const apiTable = buildApiTable(manifest);

  const post = (msg: unknown) => iframeWindow.postMessage(msg, '*');

  const onMessage = async (event: MessageEvent) => {
    if (event.source !== iframeWindow) return;
    const msg = event.data as PluginRequest;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'ready') {
      post({
        type: 'init',
        payload: {
          theme: 'light',
          locale: 'zh-CN',
          size: manifest.defaultSize ?? { w: 320, h: 200 },
        },
      });
      return;
    }

    if (msg.type === 'request') {
      const { requestId, api, args } = msg.payload ?? {};
      if (!requestId || !api) return;
      const handler = apiTable[api];
      if (!handler) {
        post({
          type: 'error',
          payload: { requestId, message: `PERMISSION_DENIED: 未声明或不存在的能力「${api}」` },
        });
        return;
      }
      try {
        const data = await handler(args ?? []);
        post({ type: 'data', payload: { requestId, data } });
      } catch (e) {
        post({ type: 'error', payload: { requestId, message: String(e) } });
      }
      return;
    }

    if (msg.type === 'setSize' && msg.payload) {
      onSetSize?.(Number(msg.payload.w) || 320, Number(msg.payload.h) || 200);
      return;
    }

    if (msg.type === 'notify' && msg.payload) {
      onNotify?.(String(msg.payload.level ?? 'info'), String(msg.payload.message ?? ''));
    }
  };

  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}
