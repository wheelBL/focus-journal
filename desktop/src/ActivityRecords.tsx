import { entryLabels, operationLabels, resultLabels, designedRoute } from '../core/usage-types';
import React, { useEffect, useMemo, useState } from 'react';
import { activityLabels, completionLabels } from '../core/activity';
import type { UsageSnapshot } from '../core/usage-types';
import { localDate } from '../core/types';
import { api } from './api';
import { Button, Field, Modal, useWorkspaceJournal } from './ui';
const sourceLabels = {
  user: '本人操作',
  ai: 'AI 建议后确认',
  api: 'API',
  sync: '同步',
  system: '系统',
};
const textValues: Record<string, Record<string, string>> = {
  status: { open: '未完成', done: '已完成', cancelled: '已取消', 'handed-off': '已交接' },
  itemType: { task: '任务', note: '笔记', event: '事件', reminder: '提醒', group: '分组' },
  completionBy: completionLabels,
  availability: { active: '可执行', paused: '已暂停' },
};
const value = (v: unknown, field: string) => {
  if (v == null) return '未设置';
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (typeof v === 'object') return JSON.stringify(v, null, 2);
  return textValues[field]?.[String(v)] ?? String(v);
};
const fieldLabels: Record<string, string> = {
  dependencyPlan: '前置任务',
  focusStartedOn: '星标日期',
  isProject: '项目标记',
  deletedAt: '删除日期',
  eventAt: '事件开始',
  eventEnd: '事件结束',
  estimateMinutes: '预计时长',
  tags: '标签',
  views: '视图',
  removed: '移除',
  itemType: '内容类型',
  relatedTaskIds: '关联任务',
  reminderRecurrence: '提醒重复安排',
  ownership: '责任安排',
  completionBy: '完成归属',
  status: '结束状态',
  dueAt: '截止时间',
  plannedDate: '计划开始',
  title: '名称',
  description: '说明',
  parentId: '父项',
  order: '顺序',
  focusDate: '重点日期',
  focusActive: '星标',
  created: '创建',
  sessions: '投入',
  deletedSessions: '已删除投入',
  estimates: '剩余估计',
  reviews: '复盘',
  itemReviews: '事项审视',
  tagIds: '标签',
  availability: '执行安排',
  reminder: '提醒',
  reviewSchedule: '审视安排',
  recurrence: '重复',
  completedAt: '实际完成',
};

export function ActivityRecords() {
  const { data, notify } = useWorkspaceJournal(),
    [kind, setKind] = useState('business'),
    [source, setSource] = useState('all'),
    [item, setItem] = useState('all'),
    [start, setStart] = useState(''),
    [end, setEnd] = useState(''),
    [operation, setOperation] = useState(''),
    [limit, setLimit] = useState(50);
  const [usage, setUsage] = useState<UsageSnapshot | null>(null),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false),
    [confirm, setConfirm] = useState<'operations' | 'ai-text' | null>(null),
    [attempt, setAttempt] = useState(0);
  const [reading, setReading] = useState(false);
  // Business history already follows the live journal. Load private usage history only on its own tabs.
  useEffect(() => {
    if (kind === 'business' || !api.usage) {
      setUsage(null);
      setError('');
      setReading(false);
      return;
    }
    let valid = true;
    setReading(true);
    setError('');
    void api.usage
      .snapshot()
      .then(s => {
        if (valid) setUsage(s);
      })
      .catch(() => {
        if (valid) setError('本机使用记录未能读取，请重试。');
      })
      .finally(() => {
        if (valid) setReading(false);
      });
    return () => {
      valid = false;
    };
  }, [attempt, kind]);
  const act = async (work: () => Promise<UsageSnapshot>) => {
    if (pending || reading) return false;
    setPending(true);
    setError('');
    try {
      setUsage(await work());
      return true;
    } catch {
      setError('使用记录操作未完成，请重试。');
      return false;
    } finally {
      setPending(false);
    }
  };
  const within = (at: string) =>
    (!start && !end) || ((!start || localDate(at) >= start) && (!end || localDate(at) <= end));
  const activities = useMemo(
    () =>
      kind !== 'business'
        ? []
        : (data.state.activities ?? [])
            .filter(
              a =>
                within(a.at) &&
                (source === 'all' || a.source === source) &&
                (item === 'all' || a.changes.some(c => c.entityId === item)) &&
                (!operation ||
                  `${a.operation} ${activityLabels[a.operation] ?? ''}`
                    .toLocaleLowerCase()
                    .includes(operation.trim().toLocaleLowerCase())),
            )
            .slice()
            .reverse(),
    [kind, data.state.activities, start, end, source, item, operation],
  );
  const operations = useMemo(
    () =>
      kind !== 'operations'
        ? []
        : (usage?.operations ?? [])
            .filter(
              a =>
                within(a.at) &&
                (!operation ||
                  `${a.operation} ${a.entry} ${activityLabels[a.operation] ?? operationLabels[a.operation] ?? ''} ${entryLabels[a.entry] ?? ''}`
                    .toLocaleLowerCase()
                    .includes(operation.trim().toLocaleLowerCase())),
            )
            .slice()
            .reverse(),
    [kind, usage, start, end, operation],
  );
  const ai = useMemo(
    () =>
      kind !== 'ai'
        ? []
        : (usage?.ai ?? [])
            .filter(
              a => within(a.at) && (item === 'all' || a.context.items.some(t => t.id === item)),
            )
            .slice()
            .reverse(),
    [kind, usage, start, end, item],
  );
  const counts = useMemo(() => {
    const result = new Map<
      string,
      {
        n: number;
        success: number;
        operation: string;
        entry: string;
        version: string;
        route: ReturnType<typeof designedRoute>;
      }
    >();
    for (const r of operations) {
      const key = `${r.operation} · ${r.entry} · ${r.version}`,
        c = result.get(key) ?? {
          n: 0,
          success: 0,
          operation: r.operation,
          entry: r.entry,
          version: r.version,
          route: designedRoute(r.operation, r.entry, r.version),
        };
      c.n++;
      if (r.result === 'success') c.success++;
      result.set(key, c);
    }
    return [...result].sort((a, b) => b[1].n - a[1].n);
  }, [operations]);
  const filtered = start || end || item !== 'all' || source !== 'all' || operation;
  const clearFilters = () => {
    setStart('');
    setEnd('');
    setItem('all');
    setSource('all');
    setOperation('');
    setLimit(50);
  };
  return (
    <section className="page activity-page">
      <header className="page-header">
        <h1>活动记录</h1>
        <div className="actions">
          {filtered && (
            <Button subtle onClick={clearFilters}>
              清除筛选
            </Button>
          )}
          {kind !== 'business' && api.usage && (
            <Button disabled={pending || reading} onClick={() => setAttempt(n => n + 1)}>
              {reading ? '正在刷新…' : '刷新记录'}
            </Button>
          )}
          {kind !== 'business' && api.usage && (
            <Button
              disabled={pending}
              onClick={() =>
                void api
                  .usage!.export()
                  .then(path => {
                    if (path) notify('本机使用记录已导出。');
                  })
                  .catch(() => setError('导出未完成。'))
              }
            >
              导出本机使用记录
            </Button>
          )}
        </div>
      </header>
      <div className="activity-filters">
        <Field label="记录类型">
          <select
            aria-label="记录类型"
            value={kind}
            disabled={pending}
            onChange={e => {
              const next = e.target.value;
              setKind(next);
              setLimit(50);
              if (next === 'operations') setItem('all');
              if (next === 'ai') setOperation('');
              if (next !== 'business') setSource('all');
            }}
          >
            <option value="business">业务活动</option>
            <option value="operations">轻量操作</option>
            <option value="ai">AI 使用</option>
          </select>
        </Field>
        <Field label="开始日期">
          <input
            aria-label="活动开始日期"
            type="date"
            value={start}
            onChange={e => setStart(e.target.value)}
          />
        </Field>
        <Field label="结束日期">
          <input
            aria-label="活动结束日期"
            type="date"
            value={end}
            onChange={e => setEnd(e.target.value)}
          />
        </Field>
        {kind !== 'operations' && (
          <Field label="事项">
            <select aria-label="活动事项" value={item} onChange={e => setItem(e.target.value)}>
              <option value="all">全部事项</option>
              {data.state.tasks.map(t => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        {kind === 'business' && (
          <Field label="来源">
            <select aria-label="活动来源" value={source} onChange={e => setSource(e.target.value)}>
              <option value="all">全部来源</option>
              {Object.entries(sourceLabels).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        )}
        {kind !== 'ai' && (
          <Field label="操作">
            <input
              type="search"
              placeholder="如 添加标签"
              aria-label="查找活动操作"
              value={operation}
              onChange={e => setOperation(e.target.value)}
            />
          </Field>
        )}
      </div>
      {start && end && start > end && <p role="alert">开始日期不能晚于结束日期。</p>}
      {error && (
        <p role="alert">
          {error} <Button onClick={() => setAttempt(n => n + 1)}>重试读取</Button>
        </p>
      )}
      {usage?.error && <p role="alert">{usage.error}</p>}
      {kind === 'business' ? (
        <>
          <p className="muted">{activities.length} 条业务活动</p>
          {activities.slice(0, limit).map(a => (
            <article className="activity-row" key={a.id}>
              <header>
                <strong>{activityLabels[a.operation] ?? a.operation}</strong>
                <small>
                  {new Date(a.at).toLocaleString('zh-CN')} · {sourceLabels[a.source]}
                </small>
              </header>
              <p>
                {[...new Set(a.changes.map(c => c.title))].slice(0, 6).join('、')}
                {a.truncated ? ' · 改动较多，仅列出前 200 项' : ''}
              </p>
              <details>
                <summary>查看变化 · {a.changes.length} 项</summary>
                {a.changes.map((c, i) => (
                  <div className="activity-change" key={i}>
                    <strong>
                      {c.title} · {fieldLabels[c.field] ?? c.field}
                    </strong>
                    <pre>
                      {value(c.before, c.field)} → {value(c.after, c.field)}
                    </pre>
                  </div>
                ))}
              </details>
            </article>
          ))}
          {activities.length === 0 && <p>此范围暂无活动。</p>}
        </>
      ) : kind === 'operations' ? (
        <>
          <p className="muted">仅记录操作、入口、结果和版本。实际点击次数与耗时未采集。</p>
          {usage && (
            <div className="actions">
              <label>
                <input
                  aria-label="启用轻量操作记录"
                  type="checkbox"
                  checked={usage.enabled}
                  disabled={pending || reading}
                  onChange={e => void act(() => api.usage!.configure(e.target.checked))}
                />
                启用轻量操作记录
              </label>
              <Button disabled={pending || reading} onClick={() => setConfirm('operations')}>
                清空轻量操作记录…
              </Button>
            </div>
          )}
          <p className="muted">双击和组合键各算一次动作。最少动作数按对应版本的操作路径估算。</p>
          <details>
            <summary>按操作、入口与版本汇总 · {operations.length} 条</summary>
            {counts.slice(0, 100).map(([name, c]) => (
              <p key={name} title={name}>
                {activityLabels[c.operation] ?? operationLabels[c.operation] ?? c.operation} ·{' '}
                {entryLabels[c.entry] ?? c.entry} · {c.version}：{c.n} 次，成功 {c.success} 次 ·{' '}
                {c.route ? `设计最少 ${c.route.steps} 步（${c.route.start}）` : '设计路线未知'}
              </p>
            ))}
          </details>
          <table className="operation-table">
            <thead>
              <tr>
                <th>操作</th>
                <th>入口</th>
                <th>结果</th>
                <th>版本</th>
              </tr>
            </thead>
            <tbody>
              {operations.slice(0, limit).map(r => (
                <tr key={r.id}>
                  <td>
                    {activityLabels[r.operation] ?? operationLabels[r.operation] ?? r.operation}
                  </td>
                  <td title={r.entry}>{entryLabels[r.entry] ?? r.entry}</td>
                  <td>{resultLabels[r.result]}</td>
                  <td>{r.version}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">本机滚动保留最近 5000 条。暂停或清空不会影响业务活动与投入记录。</p>
        </>
      ) : (
        <>
          <p className="muted">
            本机保留最近 200 次 AI 使用详情。日志备份和跨设备同步均不包含这些详情。
          </p>
          {api.usage && (
            <Button disabled={pending || reading} onClick={() => setConfirm('ai-text')}>
              清理 AI 详细文本…
            </Button>
          )}
          {ai.slice(0, limit).map(r => (
            <article key={r.id} className="activity-row">
              <header>
                <strong>
                  {r.model || '模型尚未连接'} ·{' '}
                  {
                    { running: '生成中', done: '已生成', error: '生成失败', cancelled: '已停止' }[
                      r.phase
                    ]
                  }
                </strong>
                <small>{new Date(r.at).toLocaleString('zh-CN')}</small>
              </header>
              <p>
                {r.context.label} · {r.context.itemCount} 个事项 ·{' '}
                {r.durationMs === undefined
                  ? '耗时未记录'
                  : `${Math.round(r.durationMs / 100) / 10} 秒`}{' '}
                · 已应用 {r.suggestions.filter(s => s.state === 'applied').length}/
                {r.suggestions.length} 条
              </p>
              <details>
                <summary>请求、分析与应用详情</summary>
                <small>{r.provider}</small>
                <h3>我的请求</h3>
                <pre>{r.prompt || '详细文本已清理'}</pre>
                <h3>发送清单</h3>
                {r.context.items.map(t => (
                  <p key={t.id}>
                    {t.path} / {t.title}
                  </p>
                ))}
                <h3>分析</h3>
                <pre>{r.text || '没有保留文本'}</pre>
                {r.truncated && <p>分析较长，本机记录仅保留前 30000 字符。</p>}
                {r.error && <p role="alert">{r.error}</p>}
                {r.usage && <p>服务返回用量：{JSON.stringify(r.usage)}</p>}
                {r.suggestions.map(s => (
                  <div className="activity-change" key={s.id}>
                    <strong>
                      {s.label} · {s.target} · {s.state === 'applied' ? '已应用' : '未应用'}
                    </strong>
                    <pre>
                      {s.before} → {s.after}
                    </pre>
                    {s.error && <p>{s.error}</p>}
                    {data.state.activities?.some(a => a.aiRunId === r.id) && (
                      <small>应用后的后续修改与撤销可在业务活动中查看。</small>
                    )}
                  </div>
                ))}
                <Field label="这次 AI 是否有帮助">
                  <select
                    aria-label={`AI 反馈 ${r.id}`}
                    disabled={pending || reading}
                    value={r.feedback ?? ''}
                    onChange={e => {
                      if (e.target.value)
                        void act(() =>
                          api.usage!.feedback(
                            r.id,
                            e.target.value as 'helpful' | 'neutral' | 'unhelpful',
                            r.feedbackNote ?? '',
                          ),
                        );
                    }}
                  >
                    <option value="">尚未评价</option>
                    <option value="helpful">有帮助</option>
                    <option value="neutral">一般</option>
                    <option value="unhelpful">无帮助</option>
                  </select>
                </Field>
              </details>
            </article>
          ))}
        </>
      )}
      {kind !== 'business' && !api.usage && <p>本机使用记录在 Windows 桌面版中提供。</p>}
      {(kind === 'business' ? activities.length : kind === 'ai' ? ai.length : operations.length) >
        limit && <Button onClick={() => setLimit(n => n + 50)}>显示更多记录</Button>}
      {confirm && (
        <Modal
          title={confirm === 'operations' ? '清空轻量操作记录' : '清理 AI 详细文本'}
          onClose={() => {
            if (!pending) setConfirm(null);
          }}
          busy={pending}
        >
          <p>
            {confirm === 'operations'
              ? '删除本机轻量操作摘要，业务活动和投入继续保留。'
              : '清理本机问题、分析正文与修改前后文本；保留使用结果、用量和基本应用统计。'}
          </p>
          <footer className="modal-actions">
            <Button disabled={pending} onClick={() => setConfirm(null)}>
              返回
            </Button>
            <Button
              primary
              disabled={pending}
              onClick={() =>
                void act(() => api.usage!.clear(confirm)).then(ok => {
                  if (ok) setConfirm(null);
                })
              }
            >
              确认清理
            </Button>
          </footer>
        </Modal>
      )}
    </section>
  );
}
