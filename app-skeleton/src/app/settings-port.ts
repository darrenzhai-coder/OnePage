// 设置项持久化端口：settings 表为契约口径（key/value），SQL 属 hhy 数据层。
// hhy 的 settings repository（A1）就位后自动接管；此前用 tauri-plugin-store 兜底。
// 仅 @/app/shell-api 可调用本端口。
// 例外：live-semester-store 在数据层初始化失败时写入 debug.lastDbError 诊断键——
// DB 故障时本端口的 Store 兜底仍可落盘，是唯一可用的诊断通道。

const isMock = import.meta.env.VITE_USE_MOCK === '1';

interface SettingsRepo {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

interface DbModule {
  getRepos?: () => Promise<{ settings: SettingsRepo }>;
}

let livePromise: Promise<SettingsRepo | null> | null = null;

/** 探测并缓存 hhy 数据层的 settings repository；失败时返回 null 并允许下次重试 */
function tryDb(): Promise<SettingsRepo | null> {
  if (!livePromise) {
    livePromise = (async () => {
      try {
        const mod = (await import('@/lib/db')) as DbModule;
        if (typeof mod.getRepos !== 'function') return null;
        const repos = await mod.getRepos();
        return repos.settings ?? null;
      } catch {
        livePromise = null;
        return null;
      }
    })();
  }
  return livePromise;
}

async function storeFallback() {
  const { Store } = await import('@tauri-apps/plugin-store');
  return Store.load('settings-fallback.json');
}

export async function getSettingValue(key: string): Promise<string | null> {
  if (isMock) {
    return (window.__MOCK_SETTINGS__ ??= {})[key] ?? null;
  }
  const repo = await tryDb();
  if (repo) return repo.get(key);
  const store = await storeFallback();
  const v = await store.get<string>(key);
  return v ?? null;
}

export async function setSettingValue(key: string, value: string): Promise<void> {
  if (isMock) {
    (window.__MOCK_SETTINGS__ ??= {})[key] = value;
    return;
  }
  const repo = await tryDb();
  if (repo) return repo.set(key, value);
  const store = await storeFallback();
  await store.set(key, value);
  await store.save();
}

declare global {
  interface Window {
    __MOCK_SETTINGS__?: Record<string, string>;
  }
}
