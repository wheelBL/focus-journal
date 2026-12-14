import { itemTypeLabels } from '../core/item-kind';
import { recordOperation } from './operation-entry';
import React, { useRef, useState } from 'react';
import { ArrowSort20Regular, Filter20Regular, Bookmark20Regular } from '@fluentui/react-icons';
import { localDate, type FilterCondition, type FilterField, type ItemFilter } from '../core/types';
import { sortLabels, effectiveSort } from '../core/item-order';
import { emptyFilter } from '../core/filters';
import {
  condition,
  describeRule,
  filterSignature,
  hasRuleField,
  relative,
  remapFilterTag,
  replaceFields,
  rulesFor,
  simpleStatusValue,
  unfinishedRules,
  withRules,
} from '../core/filter-rules';
import { useWorkspaceJournal, Button, Modal, Field } from './ui';
import { TagManager } from './Tags';
import { AdvancedFilters } from './AdvancedFilters';
import { ActionPopover } from './ActionPopover';

const dateNames = {
  focusDate: '重点日期',
  plannedDate: '计划开始',
  dueAt: '截止时间',
  completedAt: '实际完成',
};
function presetRule(
  field: keyof typeof dateNames,
  id: string,
  today: string,
): FilterCondition | undefined {
  if (id === 'any') return;
  if (id === 'unset' || id === 'set') return condition(field, id);
  if (id === 'through-today') return condition(field, 'before', relative('tomorrow'));
  if (id === 'through-week') return condition(field, 'before', relative('next-week'));
  if (id === 'overdue') return condition(field, 'before', relative('now'));
  if (id === 'range')
    return condition(
      field,
      'between',
      { kind: 'fixed', date: today },
      { kind: 'fixed', date: today },
    );
  return condition(field, 'period', id);
}
function presetValue(c: FilterCondition | undefined): string {
  if (!c) return 'any';
  if (c.op === 'unset' || c.op === 'set') return c.op;
  if (c.op === 'period') return String(c.value);
  if (
    c.op === 'before' &&
    typeof c.value === 'object' &&
    !Array.isArray(c.value) &&
    c.value?.kind === 'relative' &&
    !c.value.days
  )
    return (
      (
        { tomorrow: 'through-today', 'next-week': 'through-week', now: 'overdue' } as Record<
          string,
          string
        >
      )[c.value.anchor] ?? 'custom'
    );
  if (
    c.op === 'between' &&
    typeof c.value === 'object' &&
    !Array.isArray(c.value) &&
    c.value?.kind === 'fixed' &&
    typeof c.end === 'object' &&
    c.end.kind === 'fixed'
  )
    return 'range';
  return 'custom';
}
export function ItemFilters({
  filter,
  onChange,
  activeView,
  onView,
  onTagsChanged,
  matchCount,
  closedMatchCount = 0,
  leading,
  options,
  trailing,
}: {
  options?: React.ReactNode;
  trailing?: React.ReactNode;
  leading?: React.ReactNode;
  filter: ItemFilter;
  onChange: (f: ItemFilter) => void;
  activeView: string;
  onView: (id: string) => void;
  onTagsChanged: (f: ItemFilter) => void;
  matchCount: number;
  closedMatchCount?: number;
}) {
  const { data, run, busy, notify } = useWorkspaceJournal(),
    [open, setOpen] = useState(false),
    [advanced, setAdvanced] = useState(false),
    [saveForm, setSaveForm] = useState<{ mode: 'new' | 'rename'; name: string } | null>(null),
    [manager, setManager] = useState(false),
    [error, setError] = useState(''),
    [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false),
    savePending = useRef(false);
  const closeSave = () => {
    if (!savePending.current) setSaveForm(null);
  };
  const rules = rulesFor(filter),
    stored = data.state.views.find(v => v.id === activeView),
    dirty = !!stored && filterSignature(stored.filter) !== filterSignature(filter);
  const defaults = rulesFor(emptyFilter());
  const hasDefaultStatus =
    rules.mode === 'all' &&
    defaults.children.every(base =>
      rules.children.some(rule => JSON.stringify(base) === JSON.stringify(rule)),
    );
  const summaryRules =
    rules.mode === 'all'
      ? rules.children.filter(
          rule =>
            !hasDefaultStatus ||
            !defaults.children.some(base => JSON.stringify(base) === JSON.stringify(rule)),
        )
      : [rules];
  const canClear = filterSignature({ ...filter, sort: 'smart' }) !== filterSignature(emptyFilter());
  const direct = rules.children.filter((r): r is FilterCondition => r.kind === 'condition'),
    statusValue = simpleStatusValue(direct),
    nonStatus = direct.filter(c => c.field !== 'status'),
    quick =
      rules.mode === 'all' &&
      direct.length === rules.children.length &&
      new Set(nonStatus.map(c => c.field)).size === nonStatus.length &&
      (direct.filter(c => c.field === 'status').length <= 1 || statusValue === 'unfinished');
  const field = (name: FilterField) => direct.find(c => c.field === name),
    change = (next: ItemFilter) => {
      onChange(next);
      setError('');
      setDeleting(false);
    };
  const set = (name: FilterField, c?: FilterCondition) =>
    change(replaceFields(filter, [name], c ? [c] : []));
  const [pendingTagMode, setPendingTagMode] = useState<'all' | 'any' | 'none'>('all');
  const tagRule = field('tags'),
    tagIds = Array.isArray(tagRule?.value) ? tagRule.value : [],
    tagMode =
      tagRule && ['all', 'any', 'none'].includes(tagRule.op)
        ? (tagRule.op as 'all' | 'any' | 'none')
        : pendingTagMode;
  const persist = async (name: string, id?: string, source = filter, apply = true) => {
    if (savePending.current) return;
    savePending.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await run({
        type: 'view.save',
        payload: { name, filter: source, ...(id ? { id } : {}) },
      });
      const saved = result.state.views.find(v => (id ? v.id === id : v.name === name.trim()))!;
      onView(saved.id);
      if (apply) onChange(structuredClone(saved.filter));
      setSaveForm(null);
      setError('');
      notify(`视图“${saved.name}”已保存，可从常用视图中打开`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  };
  const removeView = async () => {
    if (!stored || savePending.current) return;
    savePending.current = true;
    setSaving(true);
    setError('');
    try {
      await run({ type: 'view.delete', payload: { id: stored.id } });
      onView('');
      setDeleting(false);
      notify('视图已删除；事项和当前筛选结果保留。');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !saveForm?.name.trim()) return;
    await persist(
      saveForm.name,
      saveForm.mode === 'rename' ? stored?.id : undefined,
      saveForm.mode === 'rename' ? stored?.filter : filter,
      saveForm.mode !== 'rename',
    );
  };
  return (
    <div
      className="filter-area"
      onChangeCapture={e => {
        if (
          e.target instanceof HTMLSelectElement ||
          (e.target instanceof HTMLInputElement && e.target.type === 'checkbox')
        )
          recordOperation('filter.change', 'items.filter');
      }}
    >
      <div className="filter-controls">
        {leading}
        <label
          className="sort-control"
          title="自动先展示星标，再按逾期、今日安排、后续日期排序；父级随重点子项提前。手动和其他指定排序保持原规则。"
        >
          <span>排序</span>
          <ArrowSort20Regular aria-hidden="true" />
          <select
            aria-label="视图排序"
            title={`排序 · ${sortLabels[effectiveSort(filter)]}`}
            value={effectiveSort(filter)}
            onChange={e => change({ ...filter, sort: e.target.value as ItemFilter['sort'] })}
          >
            {Object.entries(sortLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <Button subtle aria-expanded={open} onClick={() => setOpen(v => !v)}>
          <Filter20Regular />
          筛选
        </Button>
        <select
          className="saved-view-select"
          aria-label="常用视图"
          value={stored?.id ?? ''}
          onChange={e => {
            const view = data.state.views.find(v => v.id === e.target.value);
            onView(view?.id ?? '');
            change(view ? structuredClone(view.filter) : emptyFilter());
            setSaveForm(null);
          }}
        >
          <option value="">常用视图</option>
          {data.state.views.map(v => (
            <option value={v.id} key={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        {dirty && <span className="view-dirty">有未保存修改</span>}
        {dirty && (
          <Button subtle disabled={busy} onClick={() => void persist(stored!.name, stored!.id)}>
            更新当前视图
          </Button>
        )}
        <ActionPopover entry="items.view-options" label="视图选项">
          <span className="action-group-label">显示方式</span>
          {options}
          <hr />
          <span className="action-group-label">
            {stored ? '当前视图 · ' + stored.name : '保存筛选'}
          </span>
          <Button
            subtle
            onClick={() => {
              setSaveForm({ mode: 'new', name: '' });
              setError('');
            }}
          >
            <Bookmark20Regular />
            {stored ? '另存为新视图' : '保存视图'}
          </Button>
          {stored && (
            <>
              <Button
                subtle
                onClick={() => {
                  setSaveForm({ mode: 'rename', name: stored.name });
                  setError('');
                }}
              >
                重命名视图
              </Button>
              <Button
                subtle
                onClick={() => {
                  setSaveForm({ mode: 'new', name: stored.name + ' 副本' });
                  setError('');
                }}
              >
                复制视图
              </Button>
              <Button
                subtle
                onClick={() => {
                  setDeleting(true);
                  setError('');
                }}
              >
                删除视图
              </Button>
            </>
          )}
        </ActionPopover>
        {canClear && (
          <Button
            subtle
            onClick={() => {
              onView('');
              change(emptyFilter());
            }}
          >
            清除筛选
          </Button>
        )}
        {trailing}
      </div>
      {summaryRules.length > 0 && (
        <div className="filter-summary" aria-label="当前筛选条件">
          {summaryRules.map((r, i) => (
            <span className="filter-chip" key={i} title={describeRule(r, data.state, data.now)}>
              {describeRule(r, data.state)}
            </span>
          ))}
        </div>
      )}
      {closedMatchCount > 0 && filter.view === 'all' && hasRuleField(rules, 'dueAt') && (
        <div className="closed-filter-hint">
          <span>当前结果含 {closedMatchCount} 个已结束事项；其父级可能仅用于展示路径。</span>
          <Button
            subtle
            onClick={() =>
              change(replaceFields(filter, ['status'], [condition('status', 'is', 'open')]))
            }
          >
            只看未完成
          </Button>
        </div>
      )}
      {open && (
        <div className="filter-panel">
          <div className="filter-mode">
            <span>
              {advanced ? '修改条件后，结果立即更新' : '选择想看的事项，再保存为常用视图'}
            </span>
            <Button subtle aria-pressed={advanced} onClick={() => setAdvanced(v => !v)}>
              {advanced ? '常用筛选' : '高级条件'}
            </Button>
          </div>
          {advanced ? (
            <AdvancedFilters
              rules={rules}
              state={data.state}
              now={data.now}
              onChange={r => change(withRules(filter, r))}
            />
          ) : (
            <>
              {!quick && (
                <p className="complex-filter-note">
                  当前包含组合条件，已完整保留。
                  <button className="text-button" onClick={() => setAdvanced(true)}>
                    在高级条件中调整
                  </button>
                </p>
              )}
              <fieldset className="quick-fields" disabled={!quick}>
                <div className="quick-main">
                  <label>
                    责任安排
                    <select
                      aria-label="筛选责任安排"
                      value={String(field('responsibility')?.value ?? 'any')}
                      onChange={e =>
                        set(
                          'responsibility',
                          e.target.value === 'any'
                            ? undefined
                            : condition('responsibility', 'is', e.target.value),
                        )
                      }
                    >
                      <option value="any">全部责任</option>
                      <option value="self">本人负责</option>
                      <option value="handed-off">已交接</option>
                      <option value="following">待他人跟进</option>
                    </select>
                  </label>
                  <label>
                    完成归属
                    <select
                      aria-label="筛选完成归属"
                      value={String(field('completionBy')?.value ?? 'any')}
                      onChange={e =>
                        set(
                          'completionBy',
                          e.target.value === 'any'
                            ? undefined
                            : condition('completionBy', 'is', e.target.value),
                        )
                      }
                    >
                      <option value="any">全部归属</option>
                      <option value="self">本人完成</option>
                      <option value="other">他人完成</option>
                      <option value="shared">共同完成</option>
                      <option value="unknown">未注明</option>
                    </select>
                  </label>
                  <label>
                    类型
                    <select
                      aria-label="筛选条目类型"
                      value={String(field('itemType')?.value ?? 'any')}
                      onChange={e =>
                        set(
                          'itemType',
                          e.target.value === 'any'
                            ? undefined
                            : condition('itemType', 'is', e.target.value),
                        )
                      }
                    >
                      <option value="any">全部类型</option>
                      {Object.entries(itemTypeLabels).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    状态
                    <select
                      aria-label="筛选状态"
                      value={statusValue}
                      onChange={e =>
                        change(
                          replaceFields(
                            filter,
                            ['status'],
                            e.target.value === 'any'
                              ? []
                              : e.target.value === 'unfinished'
                                ? unfinishedRules()
                                : [condition('status', 'is', e.target.value)],
                          ),
                        )
                      }
                    >
                      <option value="any">全部状态</option>
                      <option value="open">未完成</option>
                      <option value="unfinished">未结束（含笔记、事件）</option>
                      <option value="done">已完成</option>
                      <option value="cancelled">已取消</option>
                      <option value="handed-off">已交接（关闭）</option>
                      <option value="custom" disabled>
                        自定义条件
                      </option>
                    </select>
                  </label>
                  <label>
                    可执行情况
                    <select
                      aria-label="筛选可执行情况"
                      value={
                        field('availability')?.op === 'is'
                          ? String(field('availability')!.value)
                          : 'any'
                      }
                      onChange={e =>
                        set(
                          'availability',
                          e.target.value === 'any'
                            ? undefined
                            : condition('availability', 'is', e.target.value),
                        )
                      }
                    >
                      <option value="any">全部安排</option>
                      <option value="active">可做安排</option>
                      <option value="paused">已暂停（含父级）</option>
                    </select>
                  </label>
                  <label>
                    截止时间
                    <select
                      aria-label="筛选截止时间"
                      value={presetValue(field('dueAt'))}
                      onChange={e =>
                        set('dueAt', presetRule('dueAt', e.target.value, localDate(data.now)))
                      }
                    >
                      <DateOptions field="dueAt" />
                    </select>
                  </label>
                </div>
                <div className="date-filters">
                  {(['plannedDate', 'completedAt', 'focusDate'] as const).map(name => (
                    <label key={name}>
                      {dateNames[name]}
                      <select
                        aria-label={`筛选${dateNames[name]}`}
                        value={presetValue(field(name))}
                        onChange={e =>
                          set(name, presetRule(name, e.target.value, localDate(data.now)))
                        }
                      >
                        <DateOptions field={name} />
                      </select>
                    </label>
                  ))}
                </div>
                {(['dueAt', 'plannedDate', 'completedAt', 'focusDate'] as const).map(name => {
                  const c = field(name);
                  return (
                    presetValue(c) === 'range' &&
                    c && (
                      <div className="quick-range" key={name}>
                        <span>{dateNames[name]}范围</span>
                        <input
                          aria-label={`${dateNames[name]}范围起点`}
                          type="date"
                          value={(c.value as { date: string }).date}
                          onChange={e =>
                            set(name, { ...c, value: { kind: 'fixed', date: e.target.value } })
                          }
                        />
                        <span>至</span>
                        <input
                          aria-label={`${dateNames[name]}范围终点`}
                          type="date"
                          value={(c.end as { date: string }).date}
                          onChange={e =>
                            set(name, { ...c, end: { kind: 'fixed', date: e.target.value } })
                          }
                        />
                        <small>含结束当天</small>
                      </div>
                    )
                  );
                })}
                {field('dueAt') && (
                  <p className="date-filter-hint">
                    {describeRule(field('dueAt')!, data.state, data.now)}
                    {field('dueAt')?.op === 'before'
                      ? '；未设置截止时间的事项不包含在内。'
                      : ''}{' '}
                    “某日前”按前一天归入日期视图。
                  </p>
                )}
                <div className="filter-tags">
                  <div>
                    <strong>标签</strong>
                    <select
                      aria-label="标签匹配方式"
                      value={
                        tagRule && ['none', 'set', 'unset'].includes(tagRule.op)
                          ? tagRule.op
                          : tagMode
                      }
                      onChange={e => {
                        const op = e.target.value as 'all' | 'any' | 'none' | 'set' | 'unset';
                        if (op === 'all' || op === 'any' || op === 'none') setPendingTagMode(op);
                        set(
                          'tags',
                          op === 'set' || op === 'unset'
                            ? condition('tags', op)
                            : tagIds.length
                              ? condition('tags', op, tagIds)
                              : undefined,
                        );
                      }}
                    >
                      <option value="all">包含全部</option>
                      <option value="any">包含任一</option>
                      <option value="none">不包含</option>
                      <option value="set">已设置</option>
                      <option value="unset">未设置</option>
                    </select>
                  </div>
                  {data.state.tags.length ? (
                    <div className="tag-options">
                      {data.state.tags.map(tag => (
                        <label key={tag.id}>
                          <input
                            type="checkbox"
                            disabled={tagRule?.op === 'set' || tagRule?.op === 'unset'}
                            checked={tagIds.includes(tag.id)}
                            onChange={e => {
                              const ids = e.target.checked
                                ? [...tagIds, tag.id]
                                : tagIds.filter(id => id !== tag.id);
                              set(
                                'tags',
                                ids.length
                                  ? condition(
                                      'tags',
                                      tagRule?.op === 'none' ? 'none' : tagMode,
                                      ids,
                                    )
                                  : undefined,
                              );
                            }}
                          />
                          {tag.name}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="muted">在事项详情中输入自定义标签后，可在这里筛选。</p>
                  )}
                </div>
                <label className="project-only">
                  <input
                    type="checkbox"
                    checked={field('isProject')?.value === true && field('isProject')?.op === 'is'}
                    onChange={e =>
                      set(
                        'isProject',
                        e.target.checked ? condition('isProject', 'is', true) : undefined,
                      )
                    }
                  />
                  仅项目标记
                </label>
              </fieldset>
            </>
          )}
          <div className="filter-view-options">
            <label>
              范围
              <select
                aria-label="筛选范围"
                value={filter.scopeId ?? ''}
                onChange={e => change({ ...filter, scopeId: e.target.value || null })}
              >
                <option value="">全部事项</option>
                {data.state.tasks
                  .filter(t => !t.archived)
                  .map(t => (
                    <option value={t.id} key={t.id}>
                      {t.title}（含后代）
                    </option>
                  ))}
              </select>
            </label>
            <Button subtle onClick={() => setManager(true)}>
              管理标签
            </Button>
          </div>
        </div>
      )}
      {saveForm && (
        <Modal
          title={saveForm.mode === 'rename' ? '重命名视图' : '保存当前视图'}
          onClose={closeSave}
          busy={saving}
        >
          <form className="view-save-dialog" onSubmit={e => void save(e)}>
            <fieldset className="dialog-fields" disabled={saving}>
              <p className="muted">
                {saveForm.mode === 'rename'
                  ? '只修改名称；原视图条件和当前未保存的筛选修改分别保留。'
                  : '保存当前筛选条件、事项范围与排序，之后可从“常用视图”直接打开。'}
              </p>
              <Field label="视图名称">
                <input
                  aria-label="常用视图名称"
                  autoFocus
                  required
                  maxLength={60}
                  placeholder="例如：本周需完成"
                  value={saveForm.name}
                  onChange={e => {
                    if (!savePending.current) setSaveForm({ ...saveForm, name: e.target.value });
                  }}
                />
              </Field>
              {saveForm.mode !== 'rename' && (
                <div className="saved-view-preview">
                  {rules.children.length ? (
                    rules.children.map((r, i) => <span key={i}>{describeRule(r, data.state)}</span>)
                  ) : (
                    <span>当前全部事项</span>
                  )}
                  <span>匹配 {matchCount} 个事项</span>
                </div>
              )}
              {error && (
                <p className="filter-error" role="alert">
                  {error}
                </p>
              )}
              <footer className="modal-actions">
                <Button subtle type="button" disabled={saving} onClick={closeSave}>
                  取消
                </Button>
                <Button primary type="submit" disabled={!saveForm.name.trim() || busy || saving}>
                  {saving ? '正在保存…' : '保存'}
                </Button>
              </footer>
            </fieldset>
          </form>
        </Modal>
      )}

      {deleting && stored && (
        <Modal
          title="删除视图"
          busy={saving}
          onClose={() => {
            if (!savePending.current) setDeleting(false);
          }}
        >
          <p>删除“{stored.name}”的视图配置？事项、投入记录和当前筛选结果都会保留。</p>
          {error && (
            <p className="filter-error" role="alert">
              {error}
            </p>
          )}
          <footer className="modal-actions">
            <Button subtle disabled={saving} onClick={() => setDeleting(false)}>
              取消
            </Button>
            <Button disabled={busy || saving} onClick={() => void removeView()}>
              {saving ? '正在删除…' : '移除视图'}
            </Button>
          </footer>
        </Modal>
      )}
      {error && !saveForm && !deleting && (
        <p className="filter-error" role="alert">
          {error}
        </p>
      )}
      {manager && (
        <TagManager
          onClose={() => setManager(false)}
          onChange={(oldId, newId) => onTagsChanged(remapFilterTag(filter, oldId, newId))}
        />
      )}
    </div>
  );
}
function DateOptions({ field }: { field: keyof typeof dateNames }) {
  return (
    <>
      <option value="any">不限</option>
      <option value="today">{field === 'dueAt' ? '今天到期' : '今天'}</option>
      <option value="this-week">{field === 'dueAt' ? '本周到期' : '本周'}</option>
      <option value="through-today">{field === 'dueAt' ? '截至今天，含逾期' : '今天及以前'}</option>
      <option value="through-week">
        {field === 'dueAt' ? '截至本周末，含逾期' : '本周及以前'}
      </option>
      <option value="next-7-days">未来 7 天，含今天</option>
      <option value="this-month">本月</option>
      {field === 'dueAt' && <option value="overdue">早于此刻</option>}
      <option value="unset">未设置</option>
      <option value="set">已设置</option>
      <option value="range">自定义范围</option>
      <option value="custom" disabled>
        自定义条件（见高级）
      </option>
    </>
  );
}
