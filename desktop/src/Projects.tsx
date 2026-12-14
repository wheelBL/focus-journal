import { DependencyChainDialog } from './DependencyChainDialog';
import { ContentGroups } from './ContentGroups';
import { useContentScope } from './content-navigation';
import { RelatedDetail } from './RelatedDetail';
import { inboxItems } from '../core/inbox-review';
import { InboxReviewControl } from './InboxReviewControl';
import { desktopPlatform, primaryModifier, shortcutLabel, isMac } from './platform';
import { formatShortcut } from '../core/shortcuts';
import { useShortcuts } from './shortcuts';
import { withOperationEntry, operationEntry, recordOperation } from './operation-entry';
import { dailyFocusItems } from '../core/daily-focus';
import { useOutlineMotion } from './motion';
import { inlineDrafts } from './inline-drafts';
import { itemPresentations } from '../core/item-presentation';
import { OutlineItemRow, type OutlineRowActions } from './OutlineItemRow';
import {
  foldedDeadlines,
  outlinePaths,
  projectOutline,
  projectedChildren,
} from './outline-projection';
import { useContentMemory } from './content-page-state';
import { useOutlineSelection } from './useOutlineSelection';
import { useScrollSave } from './useScrollSave';
import { OutlineViewport, type OutlineControls } from './OutlineViewport';
import { BatchOrganize } from './BatchOrganize';
import type { BatchAction } from '../core/batch-model';
import {
  readOutlineCreation,
  writeOutlineCreation,
  consumeOutlineCreation,
  outlineCreationSignature,
  outlineCreatedEvent,
  type OutlineCreator as Creator,
} from './outline-creation-draft';
import { readTree, readLocal, writeLocal, type TreeWorkspace } from './workspace-state';
import { OutlineComposer } from './OutlineComposer';
import { useCaptureDraft } from './SemanticCapture';
import { useItemActions } from './useItemActions';
import { defaultCaptureParent } from '../core/capture-destination';
import './outline-readability.css';
import { ItemInspector } from './ItemInspector';
import { OutlineMenu } from './OutlineMenu';
import { outlineKeyAction } from './outline-keyboard';
import { isInformation, isGroup, isTask, type ItemType } from '../core/item-kind';
import { effectiveSort } from '../core/item-order';
import { useOutlineOrder } from './useOutlineOrder';
import { blockedReason, deadlineConstraint } from '../core/item-state';
import { DeadlineEditor } from './DeadlineEditor';
import { isDeadlineOverdue } from '../core/deadlines';
import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Add20Regular,
  ArrowUndo20Regular,
  ChevronRight20Regular,
  Dismiss20Regular,
  Search20Regular,
  ArrowExpand20Regular,
  ArrowMinimize20Regular,
} from '@fluentui/react-icons';
import { TaskViews } from './TaskViews';
import { symbols } from './TaskSymbols';
import { useWorkspaceJournal, Button } from './ui';
import { localDate, type Task, type ItemFilter } from '../core/types';
import {
  branchIds,
  outlineIndex,
  outlinePath,
  type OutlineIndex,
  type OutlineNode,
} from '../core/outline';
import './projects.css';
import { TagEditor } from './Tags';
import { ItemFilters } from './ItemFilters';
import { emptyFilter, filterOutline } from '../core/filters';
import {
  hasTodayFocusRule,
  hasWeeklyDeadlineRule,
  allowsStatus,
  canToggleCompleted,
  condition,
  filterSignature,
  replaceFields,
  rulesFor,
  unfinishedRules,
} from '../core/filter-rules';
import { WorkspaceContext } from './WorkspaceContext';
import { useOutlineEffort } from './useOutlineEffort';

type Drop = { id: string; position: 'before' | 'inside' | 'after' };
type TreeViewMemory = {
  selected: string | null;
  retained: string | null;
  filter: ItemFilter;
  activeView: string;
  collapsed: string[];
  showDetails: boolean;
  scrollTop: number;
  layoutPositions?: Partial<Record<'tree' | 'flat', number>>;
  layout?: 'tree' | 'flat';
  detailTab?: 'details' | 'records' | 'review';
};
const treeMemories = new Map<string, TreeViewMemory>();
function quiet(p: Promise<unknown>) {
  void p.catch(() => {});
}
function taskViewKey(filter: ItemFilter, activeView: string) {
  if (activeView) return activeView;
  if (filter.trash) return '@trash';
  if (hasTodayFocusRule(filter)) return '@today-focus';
  const responsibility = rulesFor(filter).children.find(
    rule => rule.kind === 'condition' && rule.field === 'responsibility' && rule.op === 'is',
  );
  return responsibility?.kind === 'condition'
    ? `@responsibility:${responsibility.value}`
    : filter.view;
}

export function Projects({ reviewRoot }: { reviewRoot?: string }) {
  const shortcuts = useShortcuts(),
    platform = desktopPlatform();
  const { data, run, notify, busy, dialog, navigate: workspaceNavigate } = useWorkspaceJournal(),
    state = data.state,
    baseIndex = useMemo(() => outlineIndex(state), [state]),
    index = useOutlineEffort(baseIndex, state);
  const { scopeId: sharedScope, setScopeId } = useContentScope(data.dataPath);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const presentations = useMemo(
    () => itemPresentations(index, data.timers, data.now),
    [index, data.timers, data.now],
  );
  const [openInboxRequest] = useState(() => {
    if (reviewRoot) return false;
    const requested = window.sessionStorage.getItem('journal-open-inbox') === '1';
    window.sessionStorage.removeItem('journal-open-inbox');
    if (requested) window.sessionStorage.removeItem('journal-locate');
    return requested;
  });
  const [locate] = useState(() => {
    if (reviewRoot || openInboxRequest) return null;
    const id = window.sessionStorage.getItem('journal-locate');
    window.sessionStorage.removeItem('journal-locate');
    return id;
  });
  const workspaceKey = `journal.tree.${data.dataPath}`;
  const [saved] = useState(() => {
    if (reviewRoot || locate) return null;
    const previous = readTree(workspaceKey, state) ?? treeMemories.get(workspaceKey);
    if (!previous || previous.filter.scopeId === sharedScope) return previous;
    const positions = readLocal<Record<string, Partial<TreeWorkspace>>>(
        `journal.task-positions.${data.dataPath}`,
        {},
      ),
      position =
        positions[JSON.stringify([sharedScope, taskViewKey(previous.filter, previous.activeView)])];
    return {
      ...previous,
      selected: null,
      collapsed: [],
      scrollTop: 0,
      layoutPositions: {},
      ...position,
      filter: { ...previous.filter, scopeId: sharedScope },
    };
  });
  const requestState = useItemActions();
  const [chainIds, setChainIds] = useState<string[] | null>(null);
  const [batchAction, setBatchAction] = useState<BatchAction | null>(null);
  const [detailTab, setDetailTab] = useState<'details' | 'records' | 'review'>(
    saved?.detailTab ?? 'details',
  );
  const [layout, setLayout] = useState<'tree' | 'flat'>(saved?.layout ?? 'tree');
  const [selected, setSelected] = useState<string | null>(
    () =>
      reviewRoot ??
      (locate && index.nodes.has(locate)
        ? locate
        : saved?.selected && index.nodes.has(saved.selected)
          ? saved.selected
          : (state.settings.selectedTaskId ??
            state.tasks.find(t => !t.deletedAt && !t.archived)?.id ??
            null)),
  );
  const [filter, setFilter] = useState<ItemFilter>(
      reviewRoot
        ? { ...emptyFilter(), scopeId: reviewRoot, showDone: false }
        : openInboxRequest
          ? { ...emptyFilter(), scopeId: 'inbox' }
          : { ...(saved?.filter ?? emptyFilter()), scopeId: sharedScope },
    ),
    [activeView, setActiveView] = useState(openInboxRequest ? '@inbox' : (saved?.activeView ?? '')),
    [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(saved?.collapsed ?? [])),
    [showDetails, setShowDetails] = useState(saved?.showDetails ?? true);
  const [retained, setRetained] = useState<string | null>(null),
    [menu, setMenu] = useState<{ id: string | null; x: number; y: number } | null>(null);
  const creationKey = `journal.creation.${data.dataPath}.${reviewRoot ?? 'workspace'}`;
  const [savedCreation] = useState(() =>
    readOutlineCreation(creationKey, state, data.now, reviewRoot ?? defaultCaptureParent(state)),
  );
  const [creator, setCreator] = useState<Creator | null>(savedCreation?.creator ?? null),
    [newTitle, setNewTitle] = useState(savedCreation?.capture.raw ?? ''),
    [createError, setCreateError] = useState(''),
    [creating, setCreating] = useState(false),
    [rename, setRename] = useState({ id: '', signal: 0, entry: 'items.keyboard' });
  const createPending = useRef(false),
    focusCreation = useRef(true);
  const capture = useCaptureDraft(
    newTitle,
    data.now,
    creator?.itemType ?? 'task',
    savedCreation?.capture,
  );
  const creationSignature = outlineCreationSignature(creator, capture.persistent),
    currentCreation = useRef(creationSignature),
    mounted = useRef(true);
  currentCreation.current = creationSignature;
  useEffect(() => {
    mounted.current = true;
    const saved = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail.key !== creationKey || detail.signature !== currentCreation.current) return;
      focusCreation.current = !!document.activeElement?.closest('.inline-creator');
      capture.reset();
      setNewTitle('');
      setCreateError('');
      setCreator(detail.next);
    };
    window.addEventListener(outlineCreatedEvent, saved);
    return () => {
      mounted.current = false;
      window.removeEventListener(outlineCreatedEvent, saved);
    };
  }, [creationKey]);
  useEffect(() => {
    writeOutlineCreation(creationKey, creator, capture.persistent);
  }, [creationKey, creator, capture.persistent]);
  useEffect(() => {
    if (savedCreation?.relocated)
      notify('原新增位置已不可用，草稿已保留到可用位置；请核对归属后保存。');
  }, []);
  const [dragging, setDragging] = useState<string | null>(null),
    [drop, setDrop] = useState<Drop | null>(null),
    [moveMessage, setMoveMessage] = useState('');
  const view = filter.view,
    query = filter.query,
    showDone = allowsStatus(rulesFor(filter), 'done'),
    focus = filter.scopeId,
    inboxView = activeView === '@inbox';
  const [hideEmptyGroups, setHideEmptyGroups] = useContentMemory(
    `journal.hide-empty-task-groups.${data.dataPath}`,
    false,
  );
  const [showTimes, setShowTimes] = useContentMemory(
    `journal.task-time-details.${data.dataPath}`,
    false,
  );
  const canHideEmptyGroups = !reviewRoot && !inboxView && !filter.trash;
  const hidingEmptyGroups = canHideEmptyGroups && hideEmptyGroups;
  const inboxCount = useMemo(() => inboxItems(state).length, [state]),
    inboxAvailable =
      !!index.nodes.get('inbox') &&
      outlinePath(index, 'inbox').every(
        n =>
          !(n.record as Task).archived &&
          !(n.record as Task).deletedAt &&
          (n.record as Task).status === 'open',
      );
  const openInbox = () => {
    setActiveView('@inbox');
    setFilter({ ...emptyFilter(), scopeId: 'inbox' });
    setRetained(null);
    setSelected(null);
  };
  useEffect(() => {
    if (!reviewRoot)
      setFilter(current =>
        current.scopeId === sharedScope ? current : { ...current, scopeId: sharedScope },
      );
  }, [sharedScope, reviewRoot]);
  const updateFilter = (next: ItemFilter) => {
    if (!reviewRoot && next.scopeId !== filter.scopeId) setScopeId(next.scopeId);
    if (inboxView && next.scopeId !== 'inbox')
      setActiveView(current => (current === '@inbox' ? '' : current));
    setFilter(next);
    setRetained(null);
  };
  const todayFocus = hasTodayFocusRule(filter),
    focusCount = useMemo(
      () => dailyFocusItems(index, localDate(data.now)).filter(t => t.status === 'open').length,
      [index, data.now],
    );
  const setQuery = (query: string) => updateFilter({ ...filter, query });
  const setShowDone = (showDone: boolean) =>
    updateFilter(replaceFields(filter, ['status'], showDone ? [] : unfinishedRules()));
  const setFocus = (scopeId: string | null) => {
    if (inboxView) setActiveView('');
    updateFilter({ ...filter, scopeId });
  };
  const canUndo = !!data.undoLabel;
  const [startPrompt, setStartPrompt] = useState<string | null>(null),
    [startEstimate, setStartEstimate] = useState('25');
  const layoutPositions = useRef<Partial<Record<'tree' | 'flat', number>>>({
    ...saved?.layoutPositions,
    [saved?.layout ?? 'tree']:
      saved?.layoutPositions?.[saved?.layout ?? 'tree'] ?? saved?.scrollTop ?? 0,
  });
  const scroll = useRef<HTMLDivElement>(null),
    rowRefs = useRef(new Map<string, HTMLDivElement>()),
    hover = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const pointer = useRef<{
    id: string;
    x: number;
    y: number;
    started: boolean;
    drop: Drop | null;
    root: boolean;
  } | null>(null);
  const createInput = useRef<HTMLInputElement>(null),
    creatorForm = useRef<HTMLFormElement>(null),
    creationEntry = useRef('items.inline-capture');
  const [editing, setEditing] = useState(false),
    drafts = inlineDrafts(data.dataPath);
  const activeEditor = useSyncExternalStore(
    drafts.watchActiveTreeRow,
    drafts.activeTreeRow,
    drafts.activeTreeRow,
  );
  const {
    sorted,
    placeCreated,
    reason: sortReason,
  } = useOutlineOrder(
    baseIndex,
    effectiveSort(filter),
    data.now,
    layout,
    !!creator || editing || !!dragging,
  );
  const previousFilter = useRef(filter),
    searchPosition = useRef<{ collapsed: Set<string>; scrollTop: number } | null>(null);
  useEffect(() => {
    const previous = previousFilter.current;
    previousFilter.current = filter;
    if (!previous.query && filter.query) {
      searchPosition.current = {
        collapsed: new Set(collapsed),
        scrollTop: scroll.current?.scrollTop ?? 0,
      };
      setCollapsed(new Set());
    } else if (previous.query && !filter.query && searchPosition.current) {
      const saved = searchPosition.current;
      searchPosition.current = null;
      setCollapsed(saved.collapsed);
      requestAnimationFrame(() => {
        if (scroll.current) scroll.current.scrollTop = saved.scrollTop;
      });
    }
    // Scope/view positions have their own expansion state; ordinary filters do not erase it.
  }, [filter]);
  const locationKey = JSON.stringify([focus, taskViewKey(filter, activeView)]),
    locationStorageKey = `journal.task-positions.${data.dataPath}`;
  const [savedLocations] = useState(() =>
    readLocal<
      Record<
        string,
        {
          selected: string | null;
          collapsed: string[];
          scrollTop: number;
          layoutPositions: Partial<Record<'tree' | 'flat', number>>;
          detailTab: 'details' | 'records' | 'review';
          showDetails: boolean;
        }
      >
    >(locationStorageKey, {}),
  );
  const locations = useRef(savedLocations),
    scrollSave = useScrollSave();
  const lastLocation = useRef<{ key: string; position: (typeof locations.current)[string] } | null>(
      null,
    ),
    restoringLocation = useRef(false);
  useLayoutEffect(() => {
    if (reviewRoot) return;
    const previous = lastLocation.current;
    if (previous && previous.key !== locationKey) {
      locations.current[previous.key] = previous.position;
      writeLocal(locationStorageKey, locations.current);
      const next = locations.current[locationKey];
      restoringLocation.current = true;
      setSelected(
        next?.selected ??
          (selected && (!focus || branchIds(index, focus).has(selected)) ? selected : null),
      );
      setCollapsed(new Set(next?.collapsed ?? []));
      setDetailTab(next?.detailTab ?? 'details');
      setShowDetails(next?.showDetails ?? true);
      layoutPositions.current = { ...next?.layoutPositions };
      if (scroll.current) scroll.current.scrollTop = next?.scrollTop ?? 0;
      outlineControls.current?.onScroll();
      setRetained(null);
    }
  }, [locationKey, reviewRoot]);
  useEffect(() => {
    if (reviewRoot || restoringLocation.current) return;
    const position = {
      selected,
      collapsed: [...collapsed],
      scrollTop: scroll.current?.scrollTop ?? 0,
      layoutPositions: { ...layoutPositions.current },
      detailTab,
      showDetails,
    };
    lastLocation.current = { key: locationKey, position };
    locations.current[locationKey] = position;
    writeLocal(locationStorageKey, locations.current);
  }, [locationKey, selected, collapsed, detailTab, showDetails, reviewRoot, layout]);
  const [initialTaskIds] = useState(() => new Set(state.tasks.map(task => task.id)));
  const knownTaskIds = useRef(initialTaskIds);
  const selectedNode = selected ? index.nodes.get(selected) : undefined;
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = saved?.scrollTop ?? 0;
  }, []);
  useEffect(() => {
    if (reviewRoot) return;
    const memory = {
      selected,
      retained: null,
      filter,
      activeView,
      collapsed: [...collapsed],
      showDetails,
      layout,
      detailTab,
      scrollTop: scroll.current?.scrollTop ?? 0,
      layoutPositions: { ...layoutPositions.current },
    };
    treeMemories.set(workspaceKey, memory);
    writeLocal(workspaceKey, { ...memory, completedDefaultVersion: 1 });
  }, [selected, retained, filter, activeView, collapsed, showDetails, layout, detailTab]);
  const previousItems = useRef(index);
  useEffect(() => {
    if (retained) {
      const before = previousItems.current.nodes.get(retained)?.record as Task | undefined,
        after = index.nodes.get(retained)?.record as Task | undefined;
      if (
        before &&
        after &&
        (before.status !== after.status ||
          before.deletedAt !== after.deletedAt ||
          before.archived !== after.archived)
      )
        setRetained(null);
    }
    previousItems.current = index;
  }, [index, retained]);
  const previousSavedView = useRef<{ id: string; filter: ItemFilter | undefined }>({
    id: activeView,
    filter: state.views.find(v => v.id === activeView)?.filter,
  });
  useEffect(() => {
    const current = state.views.find(v => v.id === activeView)?.filter,
      previous = previousSavedView.current;
    if (
      current &&
      previous.id === activeView &&
      previous.filter &&
      filterSignature(filter) === filterSignature(previous.filter) &&
      filterSignature(current) !== filterSignature(previous.filter)
    )
      setFilter(structuredClone(current));
    previousSavedView.current = { id: activeView, filter: current };
  }, [state.views, activeView, filter]);
  useLayoutEffect(() => {
    if (
      !focusCreation.current ||
      creating ||
      scroll.current?.closest('[hidden],[inert]') ||
      !createInput.current
    )
      return;
    createInput.current.focus({ preventScroll: true });
    const field = creatorForm.current,
      pane = scroll.current;
    (field && pane && field.offsetHeight < pane.clientHeight
      ? field
      : createInput.current
    ).scrollIntoView({ block: 'nearest' });
    focusCreation.current = false;
  }, [creator, creating]);

  const filtered = useMemo(() => {
    const result = filterOutline(state, filter, data.now, retained, index);
    const groupMatches = new Set<string>();
    for (const id of result.matches) {
      const task = index.nodes.get(id)!.record as Task;
      if (isGroup(task)) groupMatches.add(id);
      if (!reviewRoot && !isTask(task)) result.matches.delete(id);
    }
    if (!reviewRoot) {
      if (result.retained && !isTask(index.nodes.get(result.retained)?.record as Task))
        result.retained = null;
      const rows = [...result.matches];
      if (result.retained) rows.push(result.retained);
      if (!hidingEmptyGroups)
        for (const id of result.keep) {
          if (isGroup(index.nodes.get(id)?.record as Task)) rows.push(id);
        }
      result.keep = outlinePaths(index, rows);
    }
    if (inboxView) {
      result.matches.delete('inbox');
      if (!inboxAvailable) {
        result.matches.clear();
        result.keep.clear();
        result.retained = null;
      }
    }
    return { ...result, groupMatches };
  }, [
    state,
    filter,
    data.now,
    retained,
    index,
    inboxView,
    inboxAvailable,
    reviewRoot,
    hidingEmptyGroups,
  ]);
  const { matches: match, retained: pinned } = filtered;
  const weeklyResults = useMemo(
    () => !reviewRoot && !inboxView && !filter.trash && hasWeeklyDeadlineRule(filter),
    [reviewRoot, inboxView, filter],
  );
  // A visible ancestor can explain a match without becoming an execution target.
  const pathOnlyAction = (id: string) =>
    !match.has(id) &&
    (weeklyResults ||
      (!reviewRoot &&
        !inboxView &&
        !filter.trash &&
        id !== pinned &&
        !filtered.groupMatches.has(id)));
  const visibleGroupIds = useMemo(() => {
    if (!hidingEmptyGroups) return undefined;
    // The sidebar still offers other groups while viewing one branch.
    if (!focus) return outlinePaths(index, match);
    const overall = filterOutline(state, { ...filter, scopeId: null }, data.now, null, index);
    return outlinePaths(
      index,
      [...overall.matches].filter(id => isTask(index.nodes.get(id)!.record as Task)),
    );
  }, [hidingEmptyGroups, focus, index, match, state, filter, data.now]);
  const closedMatchCount = useMemo(
    () => [...match].filter(id => (index.nodes.get(id)!.record as Task).status !== 'open').length,
    [match, index],
  );
  const keep = useMemo(() => {
    const visible = new Set(filtered.keep);
    if (creator?.parentId) for (const n of outlinePath(index, creator.parentId)) visible.add(n.id);
    if (reviewRoot) {
      const scope = branchIds(index, reviewRoot);
      for (const id of visible) if (!scope.has(id)) visible.delete(id);
    }
    return visible;
  }, [filtered, index, creator?.parentId, reviewRoot]);
  const search = query.trim();
  const treeScope = inboxView ? 'inbox' : focus && (!!reviewRoot || !retained) ? focus : null;
  const rows = useMemo(() => {
    const expanded = inboxView ? new Set([...collapsed].filter(id => id !== 'inbox')) : collapsed;
    const rows = projectOutline(
      index,
      keep,
      match,
      pinned,
      treeScope,
      expanded,
      layout,
      sorted,
      !reviewRoot,
    );
    return inboxView
      ? rows
          .filter(r => r.node.id !== 'inbox')
          .map(r => ({ ...r, depth: layout === 'tree' ? Math.max(0, r.depth - 1) : r.depth }))
      : rows;
  }, [index, keep, match, pinned, treeScope, collapsed, layout, sorted, inboxView, reviewRoot]);
  const hiddenDeadlines = useMemo(
    () =>
      layout === 'tree' && collapsed.size && !filter.trash
        ? foldedDeadlines(index, match, presentations)
        : null,
    [layout, collapsed.size, filter.trash, index, match, presentations],
  );
  const previousRows = useRef(rows);
  const completingRow = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const prior = previousRows.current;
    previousRows.current = rows;
    if (restoringLocation.current) {
      restoringLocation.current = false;
      return;
    }
    if (creator) return;
    const item = selected ? (index.nodes.get(selected)?.record as Task | undefined) : undefined;
    if (
      selected &&
      keep.has(selected) &&
      (reviewRoot || !item || !isInformation(item) || isGroup(item))
    )
      return;
    const source = completingRow.current;
    const keyboard = !!source && source.dataset.outlineId === selected && !source.isConnected;
    const at =
      item?.status === 'done' || keyboard ? prior.findIndex(row => row.node.id === selected) : -1;
    if (at >= 0) {
      // Completing an item should not send a reader back to the first row.
      const nearby =
        rows.find((row, i) => i >= at && match.has(row.node.id)) ??
        rows.findLast(row => match.has(row.node.id));
      if (nearby) {
        setSelected(nearby.node.id);
        if (keyboard && document.activeElement === document.body) focusRow(nearby.node.id, true);
        return;
      }
    }
    setSelected(rows.find(r => match.has(r.node.id))?.node.id ?? rows[0]?.node.id ?? null);
  }, [selected, keep, rows, match, creator, index, reviewRoot]);
  // Consume the keyboard hand-off once, including failed saves and commands that opened a dialog.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (busy) {
      wasBusy.current = true;
      return;
    }
    if (wasBusy.current) {
      wasBusy.current = false;
      completingRow.current = null;
      return;
    }
    if (completingRow.current && completingRow.current.dataset.outlineId !== selected)
      completingRow.current = null;
  }, [busy, selected, rows]);
  useEffect(
    () => () => {
      if (hover.current) clearTimeout(hover.current.timer);
    },
    [],
  );
  const selectable = useMemo(
    () => rows.filter(r => match.has(r.node.id)).map(r => r.node.id),
    [rows, match],
  );
  const rowIds = useMemo(() => rows.map(r => r.node.id), [rows]),
    selection = useOutlineSelection(selectable, JSON.stringify({ ...filter, sort: undefined })),
    { batch } = selection;
  const insertion = useMemo(() => {
    if (!creator) return null;
    const anchor = creator.afterId ?? creator.parentId;
    // In flat results the next item can belong to a different project. Keep the draft
    // beside its anchor. In a tree insert below the entire visible branch.
    let end = anchor ? rows.findIndex(r => r.node.id === anchor) : -1;
    const level = end >= 0 ? rows[end].depth : 0;
    if (end < 0) end = rows.length - 1;
    else if (layout === 'tree') while (rows[end + 1] && rows[end + 1].depth > level) end++;
    const parent = creator.parentId ? rows.find(r => r.node.id === creator.parentId) : undefined;
    const depth = layout === 'tree' && parent ? parent.depth + 1 : 0;
    const path = creator.parentId
      ? outlinePath(index, creator.parentId)
          .map(n => n.title)
          .join(' / ')
      : '最外层';
    return {
      after: rows[end]?.node.id ?? null,
      depth,
      path,
      showPath:
        !!creator.parentId &&
        (layout === 'flat' || depth > 7 || (!parent && creator.parentId !== treeScope)),
    };
  }, [creator, rows, layout, index, treeScope]);
  const creatorAfter = insertion?.after;
  const outlineControls = useRef<OutlineControls>(null);
  // Each projection has different rows and ordering, so keep its own viewport position.
  const pendingLayoutScroll = useRef<number | null>(null);
  const changeLayout = (next: 'tree' | 'flat') => {
    if (next === layout) return;
    const top = scroll.current?.scrollTop ?? 0;
    layoutPositions.current[layout] = top;
    pendingLayoutScroll.current = layoutPositions.current[next] ?? top;
    setLayout(next);
  };
  useLayoutEffect(() => {
    if (pendingLayoutScroll.current === null || !scroll.current) return;
    scroll.current.scrollTop = pendingLayoutScroll.current;
    layoutPositions.current[layout] = scroll.current.scrollTop;
    pendingLayoutScroll.current = null;
    outlineControls.current?.onScroll();
  }, [layout]);
  const setViewExpansion = (expand: boolean) =>
    setCollapsed(previous => {
      const next = new Set(previous);
      for (const id of keep) {
        if (expand) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  // Short structural changes can animate the mounted rows even when offscreen rows are virtual.
  const smallMotion = rows.length < 90;
  const completed = useMemo(
    () => new Set(smallMotion ? state.tasks.filter(t => t.status === 'done').map(t => t.id) : []),
    [smallMotion, state.tasks],
  );
  const motionSignature = useMemo(
    () =>
      smallMotion
        ? rows
            .map(r => `${r.node.id}:${r.depth}:${collapsed.has(r.node.id)}:${r.node.title}`)
            .join('|') + JSON.stringify(creator)
        : '',
    [smallMotion, rows, collapsed, creator],
  );
  const completedSignature = useMemo(() => [...completed].join('|'), [completed]);
  useOutlineMotion(scroll, {
    signature: motionSignature,
    completed,
    completedSignature,
    enabled: smallMotion,
    dragging: !!dragging,
  });
  const focusRow = (id: string, onlyIfUnfocused = false) => {
    if (scroll.current?.closest('[hidden],[inert]')) return;
    outlineControls.current?.reveal(id);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (onlyIfUnfocused && document.activeElement !== document.body) return;
        if (
          scroll.current?.closest('[hidden],[inert]') ||
          document.activeElement?.closest('input,textarea,select,[contenteditable=true]')
        )
          return;
        rowRefs.current.get(id)?.focus();
        rowRefs.current.get(id)?.scrollIntoView({ block: 'nearest' });
      }),
    );
  };
  const select = (id: string) => {
    if (id !== selected) {
      if (pinned) notify('已离开编辑事项；它不符合当前条件，已从视图移出。');
      setRetained(null);
    }
    setSelected(id);
  };
  const selectRow = (id: string, e?: React.MouseEvent) => {
    if (e?.shiftKey && selected) selection.range(id, selected);
    else if (e && primaryModifier(e)) selection.toggle(id, selected);
    else selection.select(id);
    select(id);
    rowRefs.current.get(id)?.focus();
  };
  const reveal = (id: string) => {
    setCollapsed(previous => {
      const next = new Set(previous);
      for (const n of outlinePath(index, id)) next.delete(n.id);
      return next;
    });
    requestAnimationFrame(() => {
      if (scroll.current?.closest('[hidden],[inert]')) return;
      outlineControls.current?.reveal(id);
      requestAnimationFrame(() => {
        if (!scroll.current?.closest('[hidden],[inert]'))
          rowRefs.current.get(id)?.scrollIntoView({ block: 'nearest' });
      });
    });
  };
  useEffect(() => {
    const id = state.settings.selectedTaskId;
    if (
      id &&
      !scroll.current?.closest('[hidden],[inert]') &&
      !scroll.current?.closest('.tree-page')?.querySelector('.related-detail') &&
      (!reviewRoot || branchIds(index, reviewRoot).has(id)) &&
      !knownTaskIds.current.has(id) &&
      state.tasks.some(task => task.id === id && (reviewRoot || isTask(task)))
    ) {
      select(id);
      setRetained(id);
      reveal(id);
    }
    knownTaskIds.current = new Set(state.tasks.map(task => task.id));
  }, [state.tasks, state.settings.selectedTaskId]);
  const toggle = (id: string) =>
    setCollapsed(previous => {
      const next = new Set(previous);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const patch = (node: OutlineNode, field: string, value: unknown) => {
    setRetained(node.id);
    return run(
      field === 'plannedDate'
        ? { type: 'task.plan', payload: { id: node.id, date: value || null } }
        : { type: 'outline.patch', payload: { id: node.id, field, value } },
    );
  };
  const create = (
    parentId: string | null,
    afterId: string | null = null,
    itemType: ItemType = 'task',
  ) => {
    if (inboxView && !inboxAvailable) {
      notify('收件箱暂不可用，请先在全部任务或回收站查找原节点。');
      return;
    }
    if (createPending.current || scroll.current?.closest('[hidden],[inert]')) return;
    setMenu(null);
    if (creator && newTitle.trim()) {
      createInput.current?.focus();
      createInput.current?.scrollIntoView({ block: 'nearest' });
      notify('已返回未保存的事项；保存或取消后再新增。');
      return;
    }
    creationEntry.current = operationEntry();
    focusCreation.current = true;
    capture.reset();
    setCreator({ parentId, afterId, itemType });
    setNewTitle('');
    setCreateError('');
    if (parentId)
      setCollapsed(previous => {
        const next = new Set(previous);
        for (const n of outlinePath(index, parentId)) next.delete(n.id);
        return next;
      });
  };
  const cancelCreation = () => {
    if (createPending.current) return;
    if (newTitle.trim()) recordOperation('capture.create', creationEntry.current, 'cancelled');
    capture.reset();
    setNewTitle('');
    setCreateError('');
    setCreator(null);
    writeOutlineCreation(creationKey, null, capture.persistent);
    if (selected) focusRow(selected);
  };
  const saveNew = async (e: React.FormEvent | React.KeyboardEvent, finish = false) => {
    e.preventDefault();
    if (!creator || !newTitle.trim() || busy || createPending.current) return;
    if (capture.errors.length) {
      setCreateError(capture.errors.join(' '));
      return;
    }
    const submitted = creationSignature,
      editor = createInput.current;
    createPending.current = true;
    setCreating(true);
    setCreateError('');
    try {
      const result = await withOperationEntry(creationEntry.current, () =>
        run({ type: 'capture.create', payload: { ...creator, draft: capture.draft } }),
      );
      const node = result.state.tasks.at(-1)!;
      consumeOutlineCreation(
        creationKey,
        submitted,
        finish ? null : { ...creator, parentId: node.parentId ?? null, afterId: node.id },
      );
      if (!mounted.current || currentCreation.current !== submitted) return;
      placeCreated(node.id, node.parentId ?? null, creator.afterId);
      if (!reviewRoot && isInformation(node) && !isGroup(node)) setPreviewId(node.id);
      else {
        select(node.id);
        setRetained(node.id);
      }
      setDetailTab('details');
      requestAnimationFrame(() => {
        if (
          scroll.current?.closest('[hidden],[inert]') ||
          (document.activeElement !== editor && document.activeElement !== document.body)
        )
          return;
        rowRefs.current.get(node.id)?.scrollIntoView({ block: 'nearest' });
        if (finish) focusRow(node.id);
        else createInput.current?.focus();
      });
    } catch (e) {
      if (mounted.current && currentCreation.current === submitted) {
        setCreateError((e as Error).message);
        if (!scroll.current?.closest('[hidden],[inert]') && document.activeElement === editor)
          createInput.current?.focus();
      }
    } finally {
      createPending.current = false;
      if (mounted.current) setCreating(false);
    }
  };
  const canContain = (node: OutlineNode) =>
    (node.record as Task).status === 'open' &&
    !(node.record as Task).archived &&
    !(node.record as Task).deletedAt;
  const nestCreator = (outdent: boolean) => {
    if (!creator || busy) return;
    focusCreation.current = true;
    if (outdent) {
      const parent = creator.parentId ? index.nodes.get(creator.parentId) : null;
      if (!parent) {
        notify('已经在最外层。');
        return;
      }
      setCreator({ ...creator, parentId: parent.parentId, afterId: parent.id });
      setCreateError('');
      return;
    }
    const previous = creator.afterId
      ? index.nodes.get(creator.afterId)
      : rows.findLast(row => row.node.parentId === creator.parentId)?.node;
    if (!previous || !canContain(previous)) {
      notify('前面没有可接收子项的同级事项。');
      return;
    }
    setCollapsed(old => {
      const next = new Set(old);
      next.delete(previous.id);
      return next;
    });
    setCreator({ ...creator, parentId: previous.id, afterId: null });
    setCreateError('');
  };
  const move = async (
    id: string,
    targetId: string | null,
    position: 'before' | 'inside' | 'after' | 'root',
  ) => {
    const result = await run({ type: 'outline.move', payload: { id, targetId, position } });
    const index = outlineIndex(result.state),
      warning = deadlineConstraint(index, id) || blockedReason(index, id);
    if (warning) notify(warning);
    setDragging(null);
    setDrop(null);
    setMoveMessage('已移动，路径与投入汇总已更新');
    setSelected(id);
    setRetained(id);
    if (targetId)
      setCollapsed(previous => {
        const next = new Set(previous);
        for (const n of outlinePath(index, targetId)) next.delete(n.id);
        return next;
      });
    requestAnimationFrame(() => {
      outlineControls.current?.reveal(id);
      requestAnimationFrame(() => rowRefs.current.get(id)?.scrollIntoView({ block: 'nearest' }));
    });
  };
  const undo = async () => {
    const label = data.undoLabel;
    await run({ type: 'history.undo' });
    setMoveMessage(`已撤销：${label ?? '上一步'}`);
  };
  useEffect(() => {
    const menuSelectAll = () => {
      if (!reviewRoot && !scroll.current?.closest('[hidden],[inert]')) selection.all();
    };
    window.addEventListener('journal:select-all', menuSelectAll);
    return () => window.removeEventListener('journal:select-all', menuSelectAll);
  }, [selection.all, reviewRoot]);
  const openMenu = (id: string | null, x: number, y: number) => {
    if (id) select(id);
    setMenu({ id, x, y });
  };
  const capturePosition = (node: OutlineNode | undefined) =>
    node && isGroup(node.record as Task)
      ? { parentId: node.id, afterId: null }
      : node?.id === focus
        ? { parentId: node.id, afterId: null }
        : node
          ? { parentId: node.parentId, afterId: node.id }
          : { parentId: focus ?? defaultCaptureParent(state), afterId: null };
  const newPosition = { parentId: focus ?? null, afterId: null };
  const createHere = () => {
    if (!scroll.current?.closest('[hidden],[inert]'))
      create(newPosition.parentId, newPosition.afterId);
  };
  useEffect(() => {
    window.addEventListener('journal:new-item', createHere);
    return () => window.removeEventListener('journal:new-item', createHere);
  }, [newPosition.parentId, newPosition.afterId, creator, newTitle]);

  const start = async (node: OutlineNode, estimate?: number) => {
    select(node.id);
    const active = data.timers.find(t => t.taskId === node.id);
    if (active) {
      await run({
        type: active.paused ? 'focus.resume' : 'focus.pause',
        payload: { sessionId: active.sessionId },
      });
      return;
    }
    await run({
      type: 'focus.start',
      payload: { taskId: node.id, estimateMinutes: estimate, skipEstimate: true },
    });
    setStartPrompt(null);
  };
  const stop = async (taskId: string) => {
    const id = data.timers.find(t => t.taskId === taskId)?.sessionId;
    if (!id) return;
    await run({ type: 'focus.stop', payload: { sessionId: id } });
  };
  const moveWithKey = async (node: OutlineNode, direction: 'in' | 'out' | 'up' | 'down') => {
    if (busy) return;
    if (layout === 'flat') {
      notify('切换到树形视图后，可以用快捷键调整层级与顺序。');
      return;
    }
    const siblings = rows.map(r => r.node).filter(n => n.parentId === node.parentId),
      at = siblings.findIndex(n => n.id === node.id),
      previous = siblings[at - 1];
    if (direction === 'out') {
      const parent = node.parentId ? index.nodes.get(node.parentId) : null;
      if (!parent || reviewRoot === node.id) {
        notify('当前事项已经在可调整范围的最外层。');
        return;
      }
      await move(node.id, parent.id, 'after');
    } else if (direction === 'in') {
      if (!previous || !canContain(previous)) {
        notify('前面没有可接收子项的同级事项。');
        return;
      }
      await move(node.id, previous.id, 'inside');
    } else {
      if (effectiveSort(filter) !== 'manual') {
        notify('当前按条件自动排序；改为手动顺序后可上移或下移。');
        return;
      }
      const target = direction === 'up' ? previous : siblings[at + 1];
      if (!target) return;
      await move(node.id, target.id, direction === 'up' ? 'before' : 'after');
    }
    requestAnimationFrame(() => {
      if (
        !scroll.current?.closest('[hidden],[inert]') &&
        document.activeElement?.closest('[data-outline-id]')
      )
        rowRefs.current.get(node.id)?.focus();
    });
  };
  const insertChild = (node: OutlineNode) => {
    if (!canContain(node)) {
      notify('请先恢复这项任务，再添加子事项。');
      return;
    }
    if (!creator || !newTitle.trim()) select(node.id);
    create(node.id);
  };
  const keyboard = (e: React.KeyboardEvent<HTMLDivElement>, node: OutlineNode) => {
    if (
      e.nativeEvent.isComposing ||
      e.nativeEvent.keyCode === 229 ||
      e.nativeEvent.getModifierState('AltGraph')
    )
      return;
    if (!(e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]')) {
      if (primaryModifier(e) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selection.all();
        return;
      }
      if (
        primaryModifier(e) &&
        (isMac() ? e.shiftKey && e.key.toLowerCase() === 'x' : e.key === ' ')
      ) {
        e.preventDefault();
        selection.toggle(node.id, selected);
        return;
      }
      if (e.key === 'Escape' && batch.size) {
        e.preventDefault();
        selection.clear();
        return;
      }
    }
    const action = outlineKeyAction(e);
    if (!action) return;
    if (layout === 'flat' && (action === 'indent' || action === 'outdent')) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat && (action === 'complete' || action === 'delete')) return;
    if (
      pathOnlyAction(node.id) &&
      (action === 'toggle-timer' ||
        action === 'stop-timer' ||
        (action === 'complete' && batch.size < 2))
    )
      return;
    if (action === 'create-child') {
      if (!e.repeat) insertChild(node);
      return;
    }
    if (action === 'create-sibling') {
      if (!e.repeat) {
        const place = capturePosition(node);
        create(place.parentId, place.afterId);
      }
      return;
    }
    if (action === 'menu') {
      const box = e.currentTarget.getBoundingClientRect();
      openMenu(node.id, box.left + 50, box.top + 30);
      return;
    }
    if (action === 'rename') {
      setRename({ id: node.id, signal: rename.signal + 1, entry: 'items.keyboard.rename' });
      return;
    }
    if (['indent', 'outdent', 'move-up', 'move-down'].includes(action)) {
      quiet(
        moveWithKey(
          node,
          ({ indent: 'in', outdent: 'out', 'move-up': 'up', 'move-down': 'down' } as const)[
            action as 'indent' | 'outdent' | 'move-up' | 'move-down'
          ],
        ),
      );
      return;
    }
    if (action === 'toggle-timer' || action === 'stop-timer') {
      if (busy || e.repeat || isInformation(node.record as Task)) return;
      const timer = data.timers.find(t => t.taskId === node.id);
      if (action === 'stop-timer') {
        if (timer) quiet(stop(node.id));
      } else quiet(start(node));
      return;
    }
    if ((action === 'complete' || action === 'delete') && batch.size > 1) {
      setBatchAction(
        action === 'delete'
          ? 'delete'
          : [...batch].every(id => (index.nodes.get(id)?.record as Task)?.status !== 'open')
            ? 'open'
            : 'done',
      );
      return;
    }
    if (action === 'complete' || action === 'delete') {
      if (busy) return;
      const task = node.record as Task;
      if (task.deletedAt) {
        notify('此事项在回收站中，可从右键菜单恢复。');
        return;
      }
      if (action === 'complete' && isInformation(task)) return;
      completingRow.current =
        action === 'complete' && document.activeElement === e.currentTarget
          ? e.currentTarget
          : null;
      setRetained(null);
      quiet(
        requestState(
          node.id,
          action === 'delete' ? 'delete' : task.status === 'open' ? 'done' : 'reopen',
        ),
      );
      return;
    }
    const at = rows.findIndex(r => r.node.id === node.id),
      children = layout === 'tree' ? projectedChildren(index, node.id, keep, !reviewRoot) : [];
    let next: string | undefined;
    if (action === 'next') next = rows[at + 1]?.node.id;
    if (action === 'previous') next = rows[at - 1]?.node.id;
    if (action === 'first') next = rows[0]?.node.id;
    if (action === 'last') next = rows.at(-1)?.node.id;
    if (action === 'expand') {
      if (children.length && collapsed.has(node.id)) toggle(node.id);
      else if (children.length) next = rows[at + 1]?.node.id;
    }
    if (action === 'collapse') {
      if (children.length && !collapsed.has(node.id)) toggle(node.id);
      else
        next = rows
          .slice(0, at)
          .reverse()
          .find(row => row.depth < rows[at].depth)?.node.id;
    }
    if (next) {
      if (e.shiftKey) selection.range(next, node.id);
      else selection.select(next);
      select(next);
      focusRow(next);
    }
  };
  const endDrag = () => {
    setDragging(null);
    setDrop(null);
    if (hover.current) {
      clearTimeout(hover.current.timer);
      hover.current = null;
    }
  };
  const pointerStart = (e: React.PointerEvent, node: OutlineNode) => {
    if (e.button !== 0 || busy) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointer.current = {
      id: node.id,
      x: e.clientX,
      y: e.clientY,
      started: false,
      drop: null,
      root: false,
    };
    select(node.id);
  };
  const pointerMove = (e: React.PointerEvent) => {
    const current = pointer.current;
    if (!current) return;
    if (!current.started && Math.hypot(e.clientX - current.x, e.clientY - current.y) < 6) return;
    current.started = true;
    setDragging(current.id);
    const hit = document.elementFromPoint(e.clientX, e.clientY),
      row = hit?.closest<HTMLElement>('[data-outline-id]'),
      id = row?.dataset.outlineId;
    current.root = !!hit?.closest('[data-root-drop]');
    current.drop = null;
    if (id && row && !branchIds(index, current.id).has(id)) {
      const box = row.getBoundingClientRect(),
        ratio = (e.clientY - box.top) / box.height;
      current.drop = {
        id,
        position:
          effectiveSort(filter) !== 'manual' || layout === 'flat'
            ? 'inside'
            : ratio < 0.25
              ? 'before'
              : ratio > 0.75
                ? 'after'
                : 'inside',
      };
      if (hover.current?.id !== id) {
        if (hover.current) clearTimeout(hover.current.timer);
        hover.current = {
          id,
          timer: setTimeout(
            () =>
              setCollapsed(previous => {
                const next = new Set(previous);
                next.delete(id);
                return next;
              }),
            650,
          ),
        };
      }
    }
    setDrop(current.drop);
    const pane = scroll.current?.getBoundingClientRect();
    if (pane) {
      if (e.clientY < pane.top + 45) scroll.current?.scrollBy(0, -18);
      if (e.clientY > pane.bottom - 45) scroll.current?.scrollBy(0, 18);
    }
  };
  const pointerEnd = (e: React.PointerEvent) => {
    const current = pointer.current;
    pointer.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    if (current?.started) {
      if (current.drop)
        quiet(
          withOperationEntry('items.drag', () =>
            move(current.id, current.drop!.id, current.drop!.position),
          ),
        );
      else if (current.root)
        quiet(withOperationEntry('items.drag', () => move(current.id, null, 'root')));
    }
    endDrag();
  };
  const responsibility = rulesFor(filter).children.find(
    c => c.kind === 'condition' && c.field === 'responsibility' && c.op === 'is',
  );
  const responsibilityView =
    responsibility?.kind === 'condition' ? String(responsibility.value) : '';
  const timersById = useMemo(
    () => new Map(data.timers.map(timer => [timer.taskId, timer])),
    [data.timers],
  );
  const hasRunningTimer = data.timers.some(timer => !timer.paused);
  const tagsById = useMemo(() => new Map(state.tags.map(tag => [tag.id, tag])), [state.tags]);
  const rowToday = localDate(data.now),
    editShortcut = shortcuts.rename ? formatShortcut(shortcuts.rename, platform) : null;
  // Every event on a memoized row consults the last committed projection, including offscreen selection and filters.
  const searchKey = shortcuts['search-current'];
  const searchLabel = searchKey ? '搜索事项 · ' + formatShortcut(searchKey, platform) : '搜索事项';
  const childKey = shortcuts['create-child'];
  const childShortcut = childKey ? formatShortcut(childKey, platform) : null;
  const childAriaKey = childKey?.replace('Primary', platform === 'darwin' ? 'Meta' : 'Control');
  const handlers: OutlineRowActions = {
    insertChild,
    planToday: (id, selected) =>
      void run({ type: 'work-day.choose', payload: { id, selected } }).catch(() => {}),
    select,
    selectRow,
    keyboard,
    openMenu,
    toggle,
    patch,
    start,
    pointerStart,
    pointerMove,
    pointerEnd,
    complete: (id, action) => {
      select(id);
      setRetained(null);
      quiet(requestState(id, action));
    },
    filterTag: (id, tag) => {
      if (reviewRoot) select(id);
      else updateFilter(replaceFields(filter, ['tags'], [condition('tags', 'all', [tag])]));
    },
    cancelDrag: () => {
      pointer.current = null;
      endDrag();
    },
  };
  const rowActions = useRef(handlers);
  useLayoutEffect(() => {
    rowActions.current = handlers;
  });
  const visibleTasks = rows.length;

  const creatorRow = creator && insertion && (
    <OutlineComposer
      data={data}
      creator={creator}
      capture={capture}
      form={creatorForm}
      input={createInput}
      depth={insertion.depth}
      path={insertion.path}
      showPath={insertion.showPath}
      error={createError}
      saving={creating}
      busy={busy}
      value={newTitle}
      onCancel={cancelCreation}
      onNest={nestCreator}
      onChange={value => {
        if (!createPending.current) setNewTitle(value);
      }}
      onSave={(event, finish) => quiet(saveNew(event, finish))}
    />
  );
  const expansionActions = (
    <>
      <Button
        subtle
        className="expand-tool"
        aria-label="全部展开"
        title="全部展开"
        onClick={() => setViewExpansion(true)}
      >
        <ArrowExpand20Regular />
        <span>全部展开</span>
      </Button>
      <Button
        subtle
        className="expand-tool"
        aria-label="全部折叠"
        title="全部折叠"
        onClick={() => setViewExpansion(false)}
      >
        <ArrowMinimize20Regular />
        <span>全部折叠</span>
      </Button>
    </>
  );
  const scopeTitles = useMemo(
    () => (focus ? outlinePath(index, focus).map(node => node.title) : ['全部分组']),
    [index, focus],
  );
  const scopePath = scopeTitles.join(' / ');
  const scopeCaption = scopeTitles.length > 2 ? `… / ${scopeTitles.at(-1)}` : scopePath;
  const displayOptions = (
    <>
      {view === 'all' && (
        <label>
          <input
            type="checkbox"
            aria-label="显示已完成"
            checked={showDone}
            disabled={!canToggleCompleted(filter)}
            title={
              !canToggleCompleted(filter) ? '结束状态已由筛选条件指定，请在筛选中调整' : undefined
            }
            onChange={e => setShowDone(e.target.checked)}
          />
          显示已完成
        </label>
      )}
      {canHideEmptyGroups && (
        <label title="隐藏在当前筛选下没有任务的分组，包含所有层级的子分组">
          <input
            type="checkbox"
            aria-label="隐藏空分组"
            checked={hideEmptyGroups}
            onChange={e => setHideEmptyGroups(e.target.checked)}
          />
          隐藏空分组
        </label>
      )}
      <label title="显示估计、已用时长和计划开始">
        <input
          type="checkbox"
          aria-label="显示时间明细"
          checked={showTimes}
          onChange={e => setShowTimes(e.target.checked)}
        />
        显示时间明细
      </label>
    </>
  );
  const commonActions = (
    <>
      {(canUndo || data.redoLabel) && (
        <>
          <Button
            subtle
            disabled={!canUndo || busy}
            onClick={() => quiet(undo())}
            title={
              data.undoLabel
                ? `撤销：${data.undoLabel} · ${formatShortcut(shortcuts.undo, platform)}`
                : '没有可撤销的操作'
            }
            aria-label="撤销上一步"
          >
            <ArrowUndo20Regular />
          </Button>
          <Button
            subtle
            disabled={!data.redoLabel || busy}
            onClick={() => quiet(run({ type: 'history.redo' }))}
            title={
              data.redoLabel
                ? `重做：${data.redoLabel} · ${formatShortcut(shortcuts.redo, platform)}`
                : '没有可重做的操作'
            }
            aria-label="重做上一步"
          >
            <ArrowUndo20Regular style={{ transform: 'scaleX(-1)' }} />
          </Button>
        </>
      )}
      {!showDetails && (
        <Button subtle onClick={() => setShowDetails(true)}>
          详情
        </Button>
      )}
    </>
  );

  return (
    <section
      data-time-details={showTimes || undefined}
      className={`tree-page ${showDetails && selectedNode ? 'with-details' : ''}`}
      onFocusCapture={e => {
        if (
          (e.target as HTMLElement).matches('input,textarea') &&
          (e.target as HTMLElement).closest('.inline-editor,.task-inspector,.deadline-popover')
        )
          setEditing(true);
      }}
      onBlurCapture={() => {
        requestAnimationFrame(() => {
          const el = document.activeElement;
          if (
            !el?.matches('input,textarea') ||
            !el.closest('.inline-editor,.task-inspector,.deadline-popover')
          )
            setEditing(false);
        });
      }}
      onKeyDown={e => {
        if (
          e.nativeEvent.isComposing ||
          e.nativeEvent.keyCode === 229 ||
          e.nativeEvent.getModifierState('AltGraph')
        )
          return;
        if (e.key === 'Escape') setMenu(null);
      }}
    >
      {!reviewRoot && (
        <WorkspaceContext>
          <TaskViews
            filter={filter}
            activeView={activeView}
            focusCount={focusCount}
            starred={todayFocus}
            responsibility={responsibilityView}
            onFilter={updateFilter}
            onView={setActiveView}
          />
          <ContentGroups visibleIds={visibleGroupIds} />
        </WorkspaceContext>
      )}
      <div className="tree-workspace">
        <div className="outline-workspace">
          {!reviewRoot && (
            <header className="tree-page-header">
              <h1>
                {inboxView
                  ? '收件箱'
                  : filter.trash
                    ? '回收站'
                    : (state.views.find(v => v.id === activeView)?.name ??
                      (todayFocus
                        ? '星标'
                        : responsibilityView === 'handed-off'
                          ? '已交接'
                          : responsibilityView === 'following'
                            ? '待他人跟进'
                            : ({
                                all: '全部任务',
                                actions: '可执行',
                                unplanned: '未定开始',
                                done: '已完成',
                              }[view] ?? '事项')))}
                {!inboxView && (
                  <small className="view-scope-title" hidden={!focus} title={scopePath}>
                    {' '}
                    · {scopeCaption}
                  </small>
                )}{' '}
                <span>{inboxView ? `${inboxCount} 待整理` : `${match.size} 个事项`}</span>
              </h1>
              <div className="actions">
                {inboxView && <InboxReviewControl />}
                <label className="outline-search">
                  <Search20Regular />
                  <input
                    aria-label="在事项树中搜索"
                    maxLength={120}
                    placeholder={searchLabel}
                    title={searchLabel}
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                  />
                  {query && (
                    <button aria-label="清除搜索" onClick={() => setQuery('')}>
                      <Dismiss20Regular />
                    </button>
                  )}
                </label>
                <Button
                  disabled={inboxView && !inboxAvailable}
                  title={`在「${newPosition.parentId ? index.nodes.get(newPosition.parentId)?.title : '最外层'}」中新增${newPosition.afterId ? '，位于所选事项之后' : ''}`}
                  onClick={() => withOperationEntry('items.toolbar', createHere)}
                >
                  <Add20Regular />
                  新增事项
                </Button>
              </div>
            </header>
          )}
          {!reviewRoot && (
            <ItemFilters
              matchCount={match.size}
              closedMatchCount={closedMatchCount}
              filter={filter}
              onChange={updateFilter}
              activeView={activeView}
              onView={setActiveView}
              onTagsChanged={next => {
                setFilter(next);
                setRetained(selected);
              }}
              options={displayOptions}
              trailing={
                <div className="outline-toolbar">
                  <div className="outline-tools">{commonActions}</div>
                </div>
              }
              leading={
                <div className="layout-switch">
                  <button
                    aria-label="树形视图"
                    aria-pressed={layout === 'tree'}
                    onClick={() => changeLayout('tree')}
                  >
                    <symbols.tree aria-hidden="true" />
                    树形
                  </button>
                  <button
                    aria-label="平铺视图"
                    aria-pressed={layout === 'flat'}
                    onClick={() => changeLayout('flat')}
                  >
                    <symbols.flat aria-hidden="true" />
                    平铺
                  </button>
                  {layout === 'tree' && expansionActions}
                </div>
              }
            />
          )}
          {batch.size > 0 && (
            <div className="batch-toolbar">
              <strong role="status" aria-live="polite">
                已选 {batch.size} 条
              </strong>
              <Button onClick={() => setBatchAction('tag')}>整理所选…</Button>
              <Button
                disabled={batch.size < 2}
                onClick={() => setChainIds(rowIds.filter(id => batch.has(id)))}
              >
                按顺序建立依赖…
              </Button>
              <Button subtle onClick={() => selection.clear()}>
                取消选择
              </Button>
              <small>{shortcutLabel('Ctrl 单击增减 · Shift 连选 · 筛选变化清除选择')}</small>
            </div>
          )}
          {(reviewRoot || (focus && !inboxView)) && (
            <div className="outline-scope-row">
              <div className="outline-scope">
                {reviewRoot ? (
                  <span>完整子树 · 独立于工作视图筛选</span>
                ) : focus ? (
                  <>
                    {outlinePath(index, focus).map((n, i) => (
                      <React.Fragment key={n.id}>
                        {i > 0 && <ChevronRight20Regular />}
                        <button onClick={() => setFocus(n.id)}>{n.title}</button>
                      </React.Fragment>
                    ))}
                    <Button subtle aria-label="清除范围" onClick={() => setFocus(null)}>
                      清除范围
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          )}
          {reviewRoot && (
            <div className="outline-toolbar">
              <div className="outline-tools">
                {displayOptions}
                {expansionActions}
                {commonActions}
              </div>
            </div>
          )}
          {!reviewRoot &&
            rulesFor(filter).children.some(
              rule => rule.kind === 'condition' && rule.field === 'itemType',
            ) && (
              <p className="retained-notice">
                旧保存视图的类型条件继续保留；任务页仅显示任务。
                <button onClick={() => workspaceNavigate('notes')}>查看笔记</button>
                <button onClick={() => workspaceNavigate('reminders')}>查看提醒</button>
              </p>
            )}
          {filter.trash && (
            <p className="retained-notice">回收站：选中事项可恢复；原记录、层级和投入仍保留。</p>
          )}
          {pinned && (
            <p className="retained-notice" role="status">
              “{index.nodes.get(pinned)?.title}”不符合当前筛选，暂时保留；选择其他事项后隐藏。
            </p>
          )}
          {startPrompt && index.nodes.get(startPrompt) && (
            <div className="start-prompt">
              <div>
                <strong>先估计「{index.nodes.get(startPrompt)!.title}」</strong>
                <span>任务总估计与本次 {state.settings.targetMinutes} 分钟目标分别记录</span>
              </div>
              <input
                type="number"
                min={1}
                max={1440}
                aria-label="开始前的任务估计"
                value={startEstimate}
                onChange={e => setStartEstimate(e.target.value)}
              />
              <span>分钟</span>
              <Button
                primary
                disabled={busy}
                onClick={() => quiet(start(index.nodes.get(startPrompt)!, Number(startEstimate)))}
              >
                估计并开始
              </Button>
              <Button
                subtle
                disabled={busy}
                onClick={() => quiet(start(index.nodes.get(startPrompt)!))}
              >
                稍后估计，先开始
              </Button>
              <Button subtle aria-label="关闭开始提示" onClick={() => setStartPrompt(null)}>
                <Dismiss20Regular />
              </Button>
            </div>
          )}
          <OutlineViewport
            controls={outlineControls}
            config={[
              rowIds,
              scroll,
              creatorAfter ?? null,
              creatorForm,
              selected,
              dragging ?? activeEditor ?? (editing ? selected : null),
            ]}
            onScroll={e => {
              if (reviewRoot || pendingLayoutScroll.current !== null) return;
              const top = e.currentTarget.scrollTop;
              layoutPositions.current[layout] = top;
              const position = lastLocation.current,
                memory = treeMemories.get(workspaceKey);
              if (position?.key === locationKey) {
                position.position.scrollTop = top;
                position.position.layoutPositions = { ...layoutPositions.current };
              }
              if (memory) {
                memory.scrollTop = top;
                memory.layoutPositions = { ...layoutPositions.current };
              }
              scrollSave.schedule(() => {
                writeLocal(locationStorageKey, locations.current);
                const latest = treeMemories.get(workspaceKey);
                if (latest) writeLocal(workspaceKey, { ...latest, completedDefaultVersion: 1 });
              });
            }}
            role="tree"
            aria-multiselectable="true"
            aria-label="事项树"
            onContextMenu={e => {
              e.preventDefault();
              openMenu(null, e.clientX, e.clientY);
            }}
          >
            {rowWindow => (
              <>
                {rowWindow.slots.map(slot => {
                  if (typeof slot !== 'number')
                    return (
                      <div
                        role="presentation"
                        key={'gap:' + slot.gap}
                        style={{ height: slot.height }}
                      />
                    );
                  const { node, depth, position, size } = rows[slot];
                  const id = node.id,
                    children =
                      layout === 'tree' &&
                      projectedChildren(index, id, keep, !reviewRoot).length > 0,
                    timer = timersById.get(id);
                  return (
                    <React.Fragment key={id}>
                      <OutlineItemRow
                        workspace={data.dataPath}
                        node={node}
                        depth={depth}
                        position={position}
                        size={size}
                        index={index}
                        presentation={presentations.get(id)!}
                        hiddenOverdue={
                          children && collapsed.has(id) ? (hiddenDeadlines?.get(id) ?? 0) : 0
                        }
                        today={rowToday}
                        tags={tagsById}
                        sortReason={sortReason}
                        editShortcut={editShortcut}
                        childShortcut={childShortcut}
                        childAriaKey={childAriaKey}
                        draftParent={creator?.parentId === id}
                        canAddChild={canContain(node) && !batch.size && !filter.trash}
                        rowRefs={rowRefs}
                        actions={rowActions}
                        timer={timer ? (timer.paused ? 'paused' : 'running') : null}
                        switching={!timer && hasRunningTimer}
                        flat={layout === 'flat'}
                        expanded={children ? !collapsed.has(id) : undefined}
                        selected={id === selected}
                        batchSelected={batch.has(id)}
                        batchMode={batch.size > 0}
                        tabStop={id === rowWindow.tabStop}
                        contextRow={!match.has(id) && !filtered.groupMatches.has(id)}
                        pinned={pinned === id}
                        noExecution={pathOnlyAction(id)}
                        dragging={dragging === id}
                        drop={drop?.id === id ? drop.position : null}
                        renameSignal={rename.id === id ? rename.signal : 0}
                        renameEntry={rename.entry}
                        busy={busy}
                      />
                      {creatorAfter === id && creatorRow}
                    </React.Fragment>
                  );
                })}
                {creator && !creatorAfter && creatorRow}
                {!state.tasks.length && !creator && (
                  <div className="tree-empty">
                    <p>右键树中的位置创建事项，或从第一件事开始。</p>
                    <Button onClick={() => create(defaultCaptureParent(state))}>
                      创建第一件事
                    </Button>
                  </div>
                )}
                {(!rows.length || (!reviewRoot && !match.size)) && !creator && (
                  <div className="tree-empty">
                    <h3>
                      {inboxView
                        ? inboxAvailable
                          ? inboxCount
                            ? '没有符合条件的内容'
                            : '收件箱已整理完'
                          : '收件箱暂不可用'
                        : '没有符合条件的事项'}
                    </h3>
                    <p>
                      {inboxView
                        ? inboxAvailable
                          ? inboxCount
                            ? '可以清除筛选以查看待整理内容。'
                            : '新捕获的事项和笔记会出现在这里，可移到合适的归属。'
                          : '收件箱已被结束、删除、归档或不再存在；可在全部任务或回收站查找原节点。'
                        : '可以清除筛选，或在空白处右键创建事项。'}
                    </p>
                    {!reviewRoot && (
                      <>
                        <Button onClick={createHere}>在此新增任务</Button>
                        {focus ? (
                          <Button onClick={() => setFocus(null)}>查看全部分组</Button>
                        ) : (
                          <Button
                            onClick={() => {
                              setActiveView('');
                              updateFilter(emptyFilter());
                            }}
                          >
                            查看全部任务
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                )}
                {dragging && (
                  <div className="root-drop" data-root-drop="true">
                    拖到这里，移到最外层
                  </div>
                )}
              </>
            )}
          </OutlineViewport>
          {chainIds && (
            <DependencyChainDialog
              ids={chainIds}
              onClose={() => setChainIds(null)}
              onDone={() => selection.clear()}
            />
          )}
          {batchAction && (
            <BatchOrganize
              ids={[...batch].filter(id => index.nodes.has(id))}
              initialAction={batchAction}
              onClose={() => setBatchAction(null)}
              onDone={() => selection.clear()}
            />
          )}
          <footer className="outline-footer">
            <span role="status">
              {dragging
                ? drop
                  ? `${drop.position === 'inside' ? '作为子项放入' : drop.position === 'before' ? '放到前面' : '放到后面'}：${index.nodes.get(drop.id)?.title}`
                  : '拖到行中间成为子项，上下边缘调整顺序'
                : moveMessage ||
                  (visibleTasks === match.size
                    ? `${match.size} 个事项`
                    : `显示 ${visibleTasks} 行 · 匹配 ${match.size} 个事项`)}
            </span>
          </footer>
        </div>
        {showDetails && selectedNode && (
          <div className="workspace-inspector-slot" hidden={!!previewId}>
            <ItemInspector
              pathContext={pathOnlyAction(selectedNode.id)}
              reviewing={!!reviewRoot}
              scopeRoot={reviewRoot}
              key={selectedNode.id}
              tab={detailTab}
              setTab={setDetailTab}
              node={selectedNode}
              index={index}
              onClose={() => setShowDetails(false)}
              onSelect={id => {
                const target = index.nodes.get(id)?.record as Task;
                if (!reviewRoot && isInformation(target) && !isGroup(target)) {
                  setPreviewId(id);
                  return;
                }
                select(id);
                setRetained(id);
                reveal(id);
              }}
              onFocus={id => {
                setFocus(id);
                setCollapsed(new Set());
              }}
              onStart={() => start(selectedNode)}
              onStop={() => stop(selectedNode.id)}
              onPatch={(field, value) => patch(selectedNode, field, value)}
              onEdit={() => setRetained(selectedNode.id)}
            />
          </div>
        )}
        {previewId && (
          <RelatedDetail key={previewId} id={previewId} onClose={() => setPreviewId(null)} />
        )}
      </div>
      {menu && (
        <OutlineMenu
          allowExecution={!menu.id || !pathOnlyAction(menu.id)}
          key={menu.id ?? 'root'}
          menu={menu}
          index={index}
          close={() => setMenu(null)}
          create={create}
          rename={id => setRename({ id, signal: rename.signal + 1, entry: 'items.context.rename' })}
          patch={patch}
          scopeId={focus}
          stateAction={(id, action) => {
            setRetained(null);
            return requestState(id, action);
          }}
          undo={undo}
          restoreFocus={() => {
            if (scroll.current?.closest('[hidden],[inert]')) return;
            (
              (rowRefs.current.get(menu.id ?? '')?.isConnected
                ? rowRefs.current.get(menu.id ?? '')
                : null) ??
              scroll.current?.querySelector<HTMLElement>('[data-outline-id][tabindex="0"]') ??
              scroll.current?.querySelector<HTMLElement>('[data-outline-id]')
            )?.focus();
          }}
        />
      )}
    </section>
  );
}
