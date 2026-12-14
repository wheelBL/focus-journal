import { isImeComposing } from './ime';
import { ActivityRecords } from './ActivityRecords';
import { recordOperation } from './operation-entry';
import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { History20Regular, Clock20Regular, CheckmarkCircle20Filled } from '@fluentui/react-icons';
import { EffortReview } from './EffortReview';
import { WorkspaceContext } from './WorkspaceContext';
import { ItemReviewWorkspace } from './ItemReview';
import { reviewQueue } from '../core/item-reviews';
import { localDate } from '../core/types';
import { useWorkspaceJournal } from './ui';

type ReviewTab = 'items' | 'effort' | 'activity';
function savedTab(due: number): ReviewTab {
  try {
    const tab = window.sessionStorage.getItem('review-tab');
    if (tab === 'items' || tab === 'activity' || tab === 'effort') return tab;
  } catch {
    /* A blocked storage preference should not hide this week's progress. */
  }
  return due ? 'items' : 'effort';
}
export function Review() {
  const { data } = useWorkspaceJournal(),
    id = useId(),
    today = localDate(data.now),
    due = useMemo(() => reviewQueue(data.state, today).length, [data.state, today]);
  const [tab, setTab] = useState<ReviewTab>(() => savedTab(due));
  const panel = useRef<HTMLDivElement>(null),
    focusResults = useRef(false);
  useLayoutEffect(() => {
    if (tab === 'effort' && focusResults.current) {
      focusResults.current = false;
      panel.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    }
  }, [tab]);
  const select = (value: ReviewTab) => {
    if (value !== tab) recordOperation('navigation.review', 'review.' + value);
    setTab(value);
    try {
      window.sessionStorage.setItem('review-tab', value);
    } catch {
      /* This optional device preference must never prevent reviewing work. */
    }
  };
  const tabs = [
    ['items', `事项审视${due ? ` · ${due}` : ''}`],
    ['effort', '投入复盘'],
    ['activity', '活动记录'],
  ] as const;
  const keys = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      isImeComposing(event) ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      !(event.target instanceof HTMLElement) ||
      event.target.getAttribute('role') !== 'tab'
    )
      return;
    const at = tabs.findIndex(([value]) => value === tab),
      next =
        event.key === 'Home'
          ? 'items'
          : event.key === 'End'
            ? 'activity'
            : ['ArrowLeft', 'ArrowRight'].includes(event.key)
              ? tabs[(at + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0]
              : null;
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    select(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-review-tab="${next}"]`)?.focus();
  };
  return (
    <section className="review-module">
      <WorkspaceContext>
        <h2 className="context-heading">回顾</h2>
        <nav className="context-nav" aria-label="回顾方式侧栏">
          <button
            className={tab === 'items' ? 'selected' : ''}
            aria-current={tab === 'items' ? 'page' : undefined}
            aria-controls={`${id}-panel`}
            onClick={() => select('items')}
          >
            <CheckmarkCircle20Filled />
            <span>事项审视</span>
            {due > 0 && <small>{due}</small>}
          </button>
          <button
            className={tab === 'effort' ? 'selected' : ''}
            aria-current={tab === 'effort' ? 'page' : undefined}
            aria-controls={`${id}-panel`}
            onClick={() => select('effort')}
          >
            <Clock20Regular />
            <span>投入复盘</span>
          </button>
          <button
            className={tab === 'activity' ? 'selected' : ''}
            aria-current={tab === 'activity' ? 'page' : undefined}
            aria-controls={`${id}-panel`}
            onClick={() => select('activity')}
          >
            <History20Regular />
            <span>活动记录</span>
          </button>
        </nav>
      </WorkspaceContext>
      <div className="review-module-tabs" role="tablist" aria-label="回顾方式" onKeyDown={keys}>
        {tabs.map(([value, label]) => (
          <button
            key={value}
            id={`${id}-${value}`}
            role="tab"
            data-review-tab={value}
            tabIndex={tab === value ? 0 : -1}
            aria-selected={tab === value}
            aria-controls={`${id}-panel`}
            onClick={() => select(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div ref={panel} role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>
        {tab === 'items' ? (
          <ItemReviewWorkspace
            onSeeWeek={() => {
              focusResults.current = true;
              select('effort');
            }}
          />
        ) : tab === 'effort' ? (
          <EffortReview />
        ) : (
          <ActivityRecords />
        )}
      </div>
    </section>
  );
}
