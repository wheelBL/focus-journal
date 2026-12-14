import { useId } from 'react';
import {
  Bookmark20Regular,
  CalendarQuestionMark20Regular,
  ChevronRight20Regular,
  Flash20Regular,
  Star20Filled,
} from '@fluentui/react-icons';
import { condition, group, replaceFields, selectView, withRules } from '../core/filter-rules';
import { emptyFilter } from '../core/filters';
import type { ItemFilter } from '../core/types';
import { useContentMemory } from './content-page-state';
import { symbols } from './TaskSymbols';
import { useWorkspaceJournal } from './ui';

interface Props {
  filter: ItemFilter;
  activeView: string;
  focusCount: number;
  starred: boolean;
  responsibility: string;
  onFilter: (next: ItemFilter) => void;
  onView: (id: string) => void;
}

/** Keep saved views one click away. A selected secondary view stays visible even when folded. */
export function TaskViews({
  filter,
  activeView,
  focusCount,
  starred,
  responsibility,
  onFilter,
  onView,
}: Props) {
  const { data } = useWorkspaceJournal();
  const [expanded, setExpanded] = useContentMemory(
    `journal.task-secondary-views.${data.dataPath}`,
    false,
  );
  const navId = useId();
  const scopeId = filter.scopeId;
  const current = filter.trash
    ? 'trash'
    : activeView
      ? 'saved'
      : starred
        ? 'starred'
        : responsibility || filter.view;
  const activate = (next: ItemFilter, id = '') => {
    onView(id);
    onFilter(next);
  };
  const standard = (id: ItemFilter['view']) =>
    activate(
      id === 'all'
        ? { ...emptyFilter(), scopeId, sort: filter.sort }
        : selectView(
            replaceFields({ ...filter, trash: false }, ['focusActive', 'responsibility'], []),
            id,
          ),
    );
  const chooseRules = (...rules: ReturnType<typeof condition>[]) =>
    activate(withRules({ ...emptyFilter(), scopeId, sort: 'smart' }, group(rules)));
  const item = (
    id: string,
    label: string,
    Icon: typeof Flash20Regular,
    select: () => void,
    secondary = false,
  ) => {
    const active = current === id;
    return (
      <button
        type="button"
        aria-pressed={active}
        className={active ? 'selected' : ''}
        hidden={secondary && !active && !expanded}
        onClick={select}
        data-starred-view={id === 'starred' ? '' : undefined}
      >
        <Icon aria-hidden="true" />
        <span>{label}</span>
        {id === 'starred' && <small>{focusCount}</small>}
      </button>
    );
  };
  return (
    <>
      <div className="task-view-heading">
        <h2 className="context-heading">视图</h2>
        <button
          type="button"
          aria-label="更多视图"
          aria-controls={navId}
          aria-expanded={expanded}
          title={expanded ? '收起更多视图' : '未定开始、已完成、已交接、待他人跟进和回收站'}
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? '收起' : '更多'}
          <ChevronRight20Regular aria-hidden="true" />
        </button>
      </div>
      <nav id={navId} className="context-nav task-view-nav" aria-label="事项视图">
        {item('all', '全部任务', symbols.tasks, () => standard('all'))}
        {item('actions', '可执行', Flash20Regular, () => standard('actions'))}
        {(focusCount > 0 || starred) &&
          item('starred', '星标', Star20Filled, () =>
            chooseRules(condition('status', 'is', 'open'), condition('focusActive', 'is', true)),
          )}
        {data.state.views.map(v => (
          <button
            type="button"
            key={v.id}
            className={current === 'saved' && activeView === v.id ? 'selected' : ''}
            aria-pressed={current === 'saved' && activeView === v.id}
            title={v.name}
            onClick={() => activate(structuredClone(v.filter), v.id)}
          >
            <Bookmark20Regular aria-hidden="true" />
            <span>{v.name}</span>
          </button>
        ))}
        {item(
          'unplanned',
          '未定开始',
          CalendarQuestionMark20Regular,
          () => standard('unplanned'),
          true,
        )}
        {item('done', '已完成', symbols.done, () => standard('done'), true)}
        {item(
          'handed-off',
          '已交接',
          symbols.handedOff,
          () =>
            chooseRules(
              condition('status', 'is', 'handed-off'),
              condition('responsibility', 'is', 'handed-off'),
            ),
          true,
        )}
        {item(
          'following',
          '待他人跟进',
          symbols.following,
          () =>
            chooseRules(
              condition('status', 'is', 'handed-off'),
              condition('responsibility', 'is', 'following'),
            ),
          true,
        )}
        {item(
          'trash',
          '回收站',
          symbols.trash,
          () => activate({ ...filter, trash: !filter.trash }),
          true,
        )}
      </nav>
    </>
  );
}
