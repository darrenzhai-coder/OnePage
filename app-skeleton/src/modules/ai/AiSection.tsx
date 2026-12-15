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
} from './ai-config';
import styles from './AiPage.module.css';

export default function AiSection() {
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
      const key = await secretLoad();
      if (key) setSavedMask(maskKey(key));
    })();
  }, []);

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
      <div className={styles.cardTitle}>AI 服务（OpenAI 兼容，默认 DeepSeek）</div>
      <label className={styles.field}>
        Base URL
        <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
      </label>
      <div className={styles.grid}>
        <label className={styles.field}>
          模型
          <input value={model} onChange={(e) => setModel(e.target.value)} />
        </label>
        <label className={styles.field}>
          Temperature
          <input
            type="number"
            step="0.1"
            min="0"
            max="2"
            value={temperature}
            onChange={(e) => setTemperature(e.target.value)}
          />
        </label>
        <label className={styles.field}>
          API Key {savedMask && <span>（已保存 {savedMask}）</span>}
          <input
            type="password"
            placeholder="sk-…（存入 Windows 凭据管理器）"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
          />
        </label>
      </div>
      <div className={styles.row}>
        <button className={styles.primary} onClick={save}>
          保存
        </button>
      </div>
    </section>
  );
}
