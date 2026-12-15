// 外壳公共 API：模块唯一允许 import 的 src/app 文件（契约 module-entry.md「外壳插槽」）。
// 提供：设置项读写、状态栏条目、设置页分区注册、Toast。
// 实现细节（数据层/主题/Rust 命令）对模块不可见。

import type { ComponentType } from 'react';
import { getSettingValue, setSettingValue } from './settings-port';

// ---- 设置项读写（settings 表口径，hhy repository 就位后自动接管）----
export const getSetting = getSettingValue;
export const setSetting = setSettingValue;

// ---- F19 统一紧迫度/空闲时段（模块不得各算各的，统一走这里）----
export {
  computeUrgencies,
  getTaskUrgency,
  loadScheduleSnapshot,
  getFreeDays,
  listTaskUrgencySnapshots,
  invalidateScheduleSnapshot,
} from './schedule-service';
export type { ScheduleSnapshot, TaskUrgencyOptions } from './schedule-service';

// ---- F19.1 类型系数 t（设置页可改；模块经外壳读取）----
export { listTaskTypes, setTaskTypeCoefficient } from './task-type-service';

// ---- F8 导入（写学期状态 / 任务仓库，模块统一经外壳调用）----
export { importCourses, importTaskCsv, importIcs } from './import-service';
export type { ImportReport } from './import-service';

// ---- 全局 AI 抽屉（F5.3：Ctrl+Shift+A；模块可带动作请求唤起）----
export interface AiOpenRequest {
  /** 预填到输入框的请求，如「拆解这个任务」 */
  prompt?: string;
  /** 就地 AI 按钮附带的上下文（如任务标题） */
  context?: string;
  /** 自动发送预填请求 */
  autoSend?: boolean;
}

export function openAiDrawer(request: AiOpenRequest = {}): void {
  window.dispatchEvent(new CustomEvent<AiOpenRequest>('onepage:ai-open', { detail: request }));
}

// ---- 命令面板 / 全局搜索 / 通知中心（外壳自身监听）----
export function openCommandPalette(): void {
  window.dispatchEvent(new Event('onepage:open-command'));
}

export function openGlobalSearch(): void {
  window.dispatchEvent(new Event('onepage:open-search'));
}

export function openNotifications(): void {
  window.dispatchEvent(new Event('onepage:open-notifications'));
}

// ---- 状态栏条目 ----
export interface StatusItem {
  id: string;
  text: string;
  tone?: 'default' | 'ok' | 'warn' | 'danger';
  title?: string; // 悬停提示
}

type StatusListener = (items: StatusItem[]) => void;
const statusItems = new Map<string, StatusItem>();
const statusListeners = new Set<StatusListener>();

export function pushStatusItem(item: StatusItem): void {
  statusItems.set(item.id, item);
  emitStatus();
}

export function removeStatusItem(id: string): void {
  statusItems.delete(id);
  emitStatus();
}

export function onStatusItemsChange(listener: StatusListener): () => void {
  statusListeners.add(listener);
  listener([...statusItems.values()]);
  return () => statusListeners.delete(listener);
}

function emitStatus(): void {
  const items = [...statusItems.values()];
  statusListeners.forEach((l) => l(items));
}

// ---- 设置页分区 ----
export interface SettingsSection {
  id: string;
  title: string;
  order?: number;
  component: ComponentType;
}

const sectionRegistry = new Map<string, SettingsSection>();
const sectionListeners = new Set<(sections: SettingsSection[]) => void>();

export function registerSettingsSection(section: SettingsSection): void {
  sectionRegistry.set(section.id, section);
  const list = getSettingsSections();
  sectionListeners.forEach((l) => l(list));
}

export function getSettingsSections(): SettingsSection[] {
  return [...sectionRegistry.values()].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export function onSettingsSectionsChange(
  listener: (sections: SettingsSection[]) => void,
): () => void {
  sectionListeners.add(listener);
  listener(getSettingsSections());
  return () => sectionListeners.delete(listener);
}

// ---- Toast ----
export type ToastTone = 'info' | 'ok' | 'warn' | 'error';
export interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}

type ToastListener = (items: ToastMessage[]) => void;
let toastSeq = 0;
let toastItems: ToastMessage[] = [];
const toastListeners = new Set<ToastListener>();

export function toast(text: string, tone: ToastTone = 'info'): void {
  const id = ++toastSeq;
  toastItems = [...toastItems, { id, text, tone }];
  toastListeners.forEach((l) => l(toastItems));
  window.setTimeout(() => dismissToast(id), 4000);
}

export function dismissToast(id: number): void {
  toastItems = toastItems.filter((t) => t.id !== id);
  toastListeners.forEach((l) => l(toastItems));
}

export function onToastsChange(listener: ToastListener): () => void {
  toastListeners.add(listener);
  listener(toastItems);
  return () => toastListeners.delete(listener);
}
