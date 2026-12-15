// 主页 AI 建议卡片（F5.3）：无 Key 时用本地规则，有 Key 时后台补一条 AI 建议。
// 可忽略（当天不再出现）/ 采纳（唤起全局 AI 抽屉继续规划）。

import { useEffect, useState } from 'react';
import { Lightbulb, Sparkles, X } from 'lucide-react';
import { repoPort } from '../repo-port';
import { computeUrgencies } from '../schedule-service';
import { sortByUrgency, URGENCY_LEVEL_LABEL } from '@/lib/schedule/urgency';
import type { UrgencyBatchResult } from '@/lib/schedule/urgency';
import { openAiDrawer } from '../shell-api';
import { chatCompletion } from '@/modules/ai/provider';
import { loadAiConfig } from '@/modules/ai/ai-config';
import { buildAiContext, loadContextFlags } from './context';
import styles from './SuggestionCard.module.css';

const CACHE_KEY = 'ai.suggest.v1';
const IGNORE_KEY = 'ai.suggest.ignored';

function localDate(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function dayDiff(from: string, to: string): number {
  return Math.round(
    (new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86400000,
  );
}

interface RuleResult {
  text: string;
  todayCount: number;
  overdue: number;
}

async function buildRule(): Promise<RuleResult> {
  const today = localDate();
  const all = await repoPort.getTasks();
  const active = all.filter((t) => t.status !== 'done' && !t.settled);
  // F19.3：建议卡与今日待办/详情抽屉共用同一紧迫度，不再按「第一条逾期」拍脑袋
  let urgencyMap = new Map<string, UrgencyBatchResult>();
  try {
    urgencyMap = await computeUrgencies(active);
  } catch {
    urgencyMap = new Map();
  }

  const overdueTasks: typeof active = [];
  const todayTasks: typeof active = [];
  let tomorrow = 0;
  for (const t of active) {
    const due = t.dueDate ?? t.startDate;
    if (!due) continue;
    const diff = dayDiff(today, due);
    if (diff < 0) overdueTasks.push(t);
    else if (diff === 0) todayTasks.push(t);
    else if (diff === 1) tomorrow += 1;
  }

  const byUrgency = (list: typeof active) => sortByUrgency(list, urgencyMap);
  const describe = (t: (typeof active)[number]): string => {
    const u = urgencyMap.get(t.id);
    if (!u || u.level === 'pending') return `「${t.title}」`;
    return `「${t.title}」（${URGENCY_LEVEL_LABEL[u.level]}，U=${u.U?.toFixed(2)}）`;
  };
  const todayCount = todayTasks.length;
  const overdue = overdueTasks.length;

  if (overdue > 0) {
    const first = byUrgency(overdueTasks)[0];
    return {
      text: `有 ${overdue} 个任务已逾期，建议先处理${describe(first)}。`,
      todayCount,
      overdue,
    };
  }
  if (tomorrow >= 2) {
    return {
      text: `明天有 ${tomorrow} 个任务，是否提前今晚做一部分？`,
      todayCount,
      overdue,
    };
  }
  if (todayCount > 0) {
    const first = byUrgency(todayTasks)[0];
    return {
      text: `今天有 ${todayCount} 件事，最紧要的是${describe(first)}。`,
      todayCount,
      overdue,
    };
  }
  if (tomorrow === 1) {
    return { text: '明天有 1 个任务，今晚花 20 分钟起个头会更轻松。', todayCount, overdue };
  }
  return { text: '今天没有到期任务，适合推进长期目标或整理下一周。', todayCount, overdue };
}

export default function SuggestionCard({
  visible,
  onSuggestion,
}: {
  visible: boolean;
  /** 提供给外壳通知中心做「AI 建议摘要」 */
  onSuggestion?: (text: string) => void;
}) {
  const [rule, setRule] = useState<RuleResult | null>(null);
  const [aiText, setAiText] = useState('');
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    try {
      if (localStorage.getItem(IGNORE_KEY) === localDate()) setDismissed(true);
    } catch {
      /* 存储不可用时按未忽略处理 */
    }
    void buildRule().then(setRule).catch(() => setRule(null));
  }, [visible]);

  // 有 Key 时每天后台生成一条更贴合的建议，失败则保留规则版
  useEffect(() => {
    if (!visible || !rule) return;
    let cancelled = false;
    (async () => {
      try {
        const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? 'null') as {
          date?: string;
          text?: string;
        } | null;
        if (cached?.date === localDate() && cached.text) {
          setAiText(cached.text);
          return;
        }
      } catch {
        /* 缓存损坏则忽略 */
      }
      const config = await loadAiConfig();
      if (!config.hasKey) return;
      try {
        const flags = await loadContextFlags();
        const ctx = await buildAiContext(flags);
        const { content } = await chatCompletion([
          {
            role: 'system',
            content:
              '你是大学生任务助手。基于用户任务与课表，用一句不超过 40 字的中文给出今天的行动建议，' +
              '不要用列表，不要寒暄，只输出建议本身。',
          },
          { role: 'user', content: ctx },
        ]);
        const text = content.trim().slice(0, 120);
        if (!cancelled && text) {
          setAiText(text);
          try {
            sessionStorage.setItem(CACHE_KEY, JSON.stringify({ date: localDate(), text }));
          } catch {
            /* 缓存失败不影响展示 */
          }
        }
      } catch {
        /* 网络/鉴权失败时保留规则建议 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, rule]);

  useEffect(() => {
    const text = aiText || rule?.text;
    if (text) onSuggestion?.(text);
    else onSuggestion?.('');
  }, [aiText, rule, onSuggestion]);

  if (!visible || dismissed || !rule) return null;

  const text = aiText || rule.text;

  return (
    <div className={styles.card} role="status">
      <div className={styles.head}>
        <span className={styles.title}>
          {aiText ? <Sparkles size={13} /> : <Lightbulb size={13} />} 建议
        </span>
        <button
          type="button"
          className={styles.close}
          title="忽略（今天不再提示）"
          onClick={() => {
            setDismissed(true);
            try {
              localStorage.setItem(IGNORE_KEY, localDate());
            } catch {
              /* 仅当前会话忽略 */
            }
          }}
        >
          <X size={13} />
        </button>
      </div>
      <p className={styles.text}>{text}</p>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.apply}
          onClick={() => openAiDrawer({ prompt: '根据我的任务和课表，帮我安排今天。', autoSend: true })}
        >
          让 AI 规划
        </button>
      </div>
    </div>
  );
}
