// 设置页 AI 分区（任务书 C3-1/2：baseURL/model 可配置；Key 存 Windows 凭据管理器；掩码回显）
import { useEffect, useState } from 'react';
import { toast } from '@/app/shell-api';
import {
  loadAiConfig,
  saveAiConfig,
  secretSave,
  secretLoad,
  maskKey,
  AI_DEFAULT_BASE_URL,
  AI_DEFAULT_MODEL,
  AI_PROVIDERS,
} from './ai-config';
import styles from './AiPage.module.css';

const hintStyle = { fontSize: 12, color: 'var(--app-text-muted)', margin: '4px 0 10px' } as const;

export default function AiSection() {
  const [providerId, setProviderId] = useState('deepseek');
  const [baseUrl, setBaseUrl] = useState(AI_DEFAULT_BASE_URL);
  const [model, setModel] = useState(AI_DEFAULT_MODEL);
  const [temperature, setTemperature] = useState('0.3');
  const [keyInput, setKeyInput] = useState('');
  const [savedMask, setSavedMask] = useState<string>('');

  useEffect(() => {
    (async () => {
      const c = await loadAiConfig();
      setBaseUrl(c.baseUrl);
      setModel(c.model);
      setTemperature(String(c.temperature));
      // 按已保存的 baseUrl 反推服务商，匹配不到即自定义
      const matched = AI_PROVIDERS.find((p) => p.id !== 'custom' && p.baseUrl === c.baseUrl);
      setProviderId(matched?.id ?? 'custom');
      const key = await secretLoad();
      if (key) setSavedMask(maskKey(key));
    })();
  }, []);

  // P1：选中预设即自动填地址与模型；自定义保留手动编辑
  function applyProvider(id: string) {
    setProviderId(id);
    const preset = AI_PROVIDERS.find((p) => p.id === id);
    if (preset && preset.id !== 'custom') {
      setBaseUrl(preset.baseUrl);
      setModel(preset.model);
    }
  }

  const activePreset = AI_PROVIDERS.find((p) => p.id === providerId);

  async function save() {
    try {
      await saveAiConfig({
        baseUrl: baseUrl.trim() || AI_DEFAULT_BASE_URL,
        model: model.trim() || AI_DEFAULT_MODEL,
        temperature: Number(temperature) || 0.3,
      });
      if (keyInput.trim()) {
        await secretSave(keyInput.trim());
        setSavedMask(maskKey(keyInput.trim()));
        setKeyInput('');
      }
      toast('AI 配置已保存', 'ok');
    } catch (e) {
      toast(`保存失败：${String(e)}`, 'error');
    }
  }

  return (
    <section className={styles.card}>
      <div className={styles.cardTitle}>AI 服务</div>
      <label className={styles.field}>
        服务商
        <select value={providerId} onChange={(e) => applyProvider(e.target.value)}>
          {AI_PROVIDERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <p style={hintStyle}>选择服务商后自动填好地址与模型；用本地模型选「自定义」。</p>
      <label className={styles.field}>
        接口地址（Base URL）
        <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
      </label>
      <div className={styles.grid}>
        <label className={styles.field}>
          模型
          <input value={model} onChange={(e) => setModel(e.target.value)} />
        </label>
        <label className={styles.field}>
          回答创意度
          <input
            type="number"
            step="0.1"
            min="0"
            max="2"
            title="0–2，越小回答越严谨，建议 0.3"
            value={temperature}
            onChange={(e) => setTemperature(e.target.value)}
          />
        </label>
        <label className={styles.field}>
          API Key {savedMask && <span>（已保存 {savedMask}）</span>}
          <input
            type="password"
            placeholder="sk-…（仅保存在本机）"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
          />
        </label>
      </div>
      {activePreset?.keyUrl && (
        <p style={hintStyle}>
          还没有 Key？{' '}
          <a href={activePreset.keyUrl} target="_blank" rel="noreferrer">
            到{activePreset.name.replace('（默认）', '')}官网申请 ↗
          </a>
        </p>
      )}
      <div className={styles.row}>
        <button className={styles.primary} onClick={save}>
          保存
        </button>
      </div>
    </section>
  );
}
