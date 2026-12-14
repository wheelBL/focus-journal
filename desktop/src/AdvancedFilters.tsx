import { itemTypeLabels } from '../core/item-kind';
import React from 'react';
import type {
  DatePoint,
  FilterCondition,
  FilterField,
  FilterGroup,
  FilterOperator,
  FilterRule,
  JournalState,
} from '../core/types';
import {
  anchorLabels,
  datePointLabel,
  defaultCondition,
  fieldLabels,
  group,
  isDateField,
  operatorLabels,
  operators,
  periodLabels,
  relative,
} from '../core/filter-rules';
import { Button } from './ui';

export function DatePointEditor({
  value,
  onChange,
  label,
  now,
  includeDay = false,
}: {
  value: DatePoint;
  onChange: (v: DatePoint) => void;
  label: string;
  now: string;
  includeDay?: boolean;
}) {
  return (
    <div className="date-point">
      <select
        aria-label={`${label}日期方式`}
        value={value.kind === 'fixed' ? 'fixed' : value.anchor}
        onChange={e =>
          onChange(
            e.target.value === 'fixed'
              ? { kind: 'fixed', date: '' }
              : relative(e.target.value as keyof typeof anchorLabels),
          )
        }
      >
        <option value="fixed">指定日期</option>
        {Object.entries(anchorLabels).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      {value.kind === 'fixed' ? (
        <input
          aria-label={`${label}指定日期`}
          type="date"
          value={value.date}
          onChange={e => onChange({ kind: 'fixed', date: e.target.value })}
        />
      ) : (
        <label className="date-offset">
          偏移
          <input
            aria-label={`${label}偏移天数`}
            type="number"
            min={-36500}
            max={36500}
            value={value.days ?? 0}
            onChange={e => onChange({ ...value, days: Number(e.target.value) })}
          />
          天
        </label>
      )}
      <small>
        {value.kind === 'relative'
          ? datePointLabel(value, now)
          : includeDay
            ? '含所选结束日期当天'
            : '以所选日期的零点为界'}
      </small>
    </div>
  );
}
function ConditionEditor({
  rule,
  onChange,
  state,
  now,
  path,
}: {
  rule: FilterCondition;
  onChange: (r: FilterCondition) => void;
  state: JournalState;
  now: string;
  path: string;
}) {
  const prefix = `条件 ${path} `,
    value = rule.value;
  let editor: React.ReactNode = null;
  if (rule.op !== 'set' && rule.op !== 'unset') {
    if (isDateField(rule.field))
      editor =
        rule.op === 'period' ? (
          <select
            aria-label={`${prefix}值`}
            value={String(value)}
            onChange={e => onChange({ ...rule, value: e.target.value })}
          >
            {Object.entries(periodLabels).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        ) : (
          <div className="rule-date-values">
            <DatePointEditor
              label={`${prefix}起点`}
              value={value as DatePoint}
              now={now}
              onChange={v => onChange({ ...rule, value: v })}
            />
            {rule.op === 'between' && (
              <>
                <span>至</span>
                <DatePointEditor
                  includeDay
                  label={`${prefix}终点`}
                  value={rule.end as DatePoint}
                  now={now}
                  onChange={v => onChange({ ...rule, end: v })}
                />
              </>
            )}
          </div>
        );
    else if (rule.field === 'tags')
      editor = (
        <div className="tag-options rule-tags">
          {state.tags.length ? (
            state.tags.map(tag => (
              <label key={tag.id}>
                <input
                  aria-label={`${prefix}标签 ${tag.name}`}
                  type="checkbox"
                  checked={(value as string[]).includes(tag.id)}
                  onChange={e =>
                    onChange({
                      ...rule,
                      value: e.target.checked
                        ? [...(value as string[]), tag.id]
                        : (value as string[]).filter(id => id !== tag.id),
                    })
                  }
                />
                {tag.name}
              </label>
            ))
          ) : (
            <span className="muted">先在事项详情中添加自定义标签。</span>
          )}
        </div>
      );
    else if (rule.field === 'responsibility')
      editor = (
        <select
          aria-label={prefix + '值'}
          value={String(value)}
          onChange={e => onChange({ ...rule, value: e.target.value })}
        >
          <option value="self">本人负责</option>
          <option value="handed-off">已交接</option>
          <option value="following">待他人跟进</option>
        </select>
      );
    else if (rule.field === 'completionBy')
      editor = (
        <select
          aria-label={prefix + '值'}
          value={String(value)}
          onChange={e => onChange({ ...rule, value: e.target.value })}
        >
          <option value="self">本人完成</option>
          <option value="other">他人完成</option>
          <option value="shared">共同完成</option>
          <option value="unknown">归属未注明</option>
        </select>
      );
    else if (rule.field === 'availability')
      editor = (
        <select
          aria-label={`${prefix}值`}
          value={String(value)}
          onChange={e => onChange({ ...rule, value: e.target.value })}
        >
          <option value="active">可做安排</option>
          <option value="paused">已暂停（含父级影响）</option>
        </select>
      );
    else if (rule.field === 'itemType')
      editor = (
        <select
          aria-label={`${prefix}值`}
          value={String(value)}
          onChange={e => onChange({ ...rule, value: e.target.value })}
        >
          {Object.entries(itemTypeLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      );
    else if (rule.field === 'status')
      editor = (
        <select
          aria-label={`${prefix}值`}
          value={String(value)}
          onChange={e => onChange({ ...rule, value: e.target.value })}
        >
          <option value="open">未完成</option>
          <option value="done">已完成</option>
          <option value="cancelled">已取消</option>
          <option value="handed-off">已交接（关闭）</option>
        </select>
      );
    else if (rule.field === 'isProject' || rule.field === 'actionable')
      editor = (
        <select
          aria-label={`${prefix}值`}
          value={String(value)}
          onChange={e => onChange({ ...rule, value: e.target.value === 'true' })}
        >
          <option value="true">是</option>
          <option value="false">否</option>
        </select>
      );
    else if (rule.field === 'scope')
      editor = (
        <select
          aria-label={`${prefix}值`}
          value={String(value)}
          onChange={e => onChange({ ...rule, value: e.target.value })}
        >
          <option value="">选择事项范围</option>
          {state.tasks.map(t => (
            <option value={t.id} key={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      );
    else if (rule.field === 'estimateMinutes' || rule.field === 'actualMinutes')
      editor = (
        <div className="rule-numbers">
          <input
            type="number"
            min={0}
            aria-label={`${prefix}值`}
            value={Number(value)}
            onChange={e => onChange({ ...rule, value: Number(e.target.value) })}
          />
          {rule.op === 'between' && (
            <>
              <span>至</span>
              <input
                type="number"
                min={0}
                aria-label={`${prefix}上限`}
                value={Number(rule.end)}
                onChange={e => onChange({ ...rule, end: Number(e.target.value) })}
              />
            </>
          )}
          <span>分钟</span>
        </div>
      );
    else
      editor = (
        <input
          aria-label={`${prefix}值`}
          maxLength={120}
          value={String(value)}
          onChange={e => onChange({ ...rule, value: e.target.value })}
          placeholder="输入文字"
        />
      );
  }
  return (
    <div className="rule-fields">
      <select
        aria-label={`${prefix}字段`}
        value={rule.field}
        onChange={e => onChange(defaultCondition(e.target.value as FilterField))}
      >
        {Object.entries(fieldLabels).map(([id, name]) => (
          <option value={id} key={id}>
            {name}
          </option>
        ))}
      </select>
      <select
        aria-label={`${prefix}判断`}
        value={rule.op}
        onChange={e => onChange(defaultCondition(rule.field, e.target.value as FilterOperator))}
      >
        {operators(rule.field).map(op => (
          <option key={op} value={op}>
            {operatorLabels[op]}
          </option>
        ))}
      </select>
      <div className="rule-value">{editor}</div>
    </div>
  );
}
export function AdvancedFilters({
  rules,
  onChange,
  state,
  now,
  path = '',
}: {
  rules: FilterGroup;
  onChange: (r: FilterGroup) => void;
  state: JournalState;
  now: string;
  path?: string;
}) {
  const replace = (i: number, r: FilterRule) =>
    onChange({ ...rules, children: rules.children.map((v, n) => (n === i ? r : v)) });
  return (
    <div className="condition-group">
      <div className="group-heading">
        <select
          aria-label={path ? `条件组 ${path} 组合` : '条件组合'}
          value={rules.mode}
          onChange={e => onChange({ ...rules, mode: e.target.value as 'all' | 'any' })}
        >
          <option value="all">满足以下全部条件</option>
          <option value="any">满足以下任一条件</option>
        </select>
      </div>
      {rules.children.map((r, i) => {
        const itemPath = path ? `${path}.${i + 1}` : String(i + 1);
        return (
          <div className="condition-row" key={i}>
            {r.kind === 'group' ? (
              <AdvancedFilters
                rules={r}
                state={state}
                now={now}
                path={itemPath}
                onChange={v => replace(i, v)}
              />
            ) : (
              <ConditionEditor
                rule={r}
                state={state}
                now={now}
                path={itemPath}
                onChange={v => replace(i, v)}
              />
            )}
            <button
              className="remove-rule"
              aria-label={`移除条件 ${itemPath}`}
              onClick={() =>
                onChange({ ...rules, children: rules.children.filter((_, n) => n !== i) })
              }
            >
              ×
            </button>
          </div>
        );
      })}
      {!rules.children.length && (
        <p className="muted">
          {rules.mode === 'all' ? '没有条件，显示范围内全部事项。' : '没有任一条件，暂无匹配事项。'}
        </p>
      )}
      <div className="condition-actions">
        <Button
          subtle
          onClick={() =>
            onChange({ ...rules, children: [...rules.children, defaultCondition('status')] })
          }
        >
          添加条件
        </Button>
        <Button
          subtle
          disabled={path.split('.').filter(Boolean).length >= 8}
          onClick={() =>
            onChange({
              ...rules,
              children: [...rules.children, group([defaultCondition('status')], 'any')],
            })
          }
        >
          添加条件组
        </Button>
      </div>
    </div>
  );
}
