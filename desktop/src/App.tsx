import { routeTimerIntent } from './timer-intent';
import { FocusFinish } from './FocusFinish';
import { isTimerCommand } from '../core/timer-target';
import { scheduleImpact } from '../core/dependencies';
import { HandSessionContext, HandSessionLoader, type HandSessions } from './hand-session';
import { WindowsUpdateButton } from './WindowsUpdateButton';
import { QuitControl } from './QuitControl';
import { AiWorkspace, initialAiLayout, type AiWorkspaceRequest } from './AiWorkspace';
import { RelatedDetail } from './RelatedDetail';
import { createPortal } from 'react-dom';
import { contentGroupId } from '../core/content-workspace';
import { setContentScope } from './content-navigation';
import './content-navigation.css';
import { desktopPlatform } from './platform';
import { shortcutAction, formatShortcut } from '../core/shortcuts';
import { useShortcuts } from './shortcuts';
import { useEditActions } from './useEditActions';
import { recordOperation, operationEntry, withOperationEntry } from './operation-entry';
import { BreakBar } from './BreakBar';
import { AppearanceQuickSwitch } from './AppearanceSettings';
import { useEnterMotion } from './motion';
import { JournalClock } from './JournalClock';
import { readLocal, writeLocal } from './workspace-state';
import { restoreLocation, validWorkspaceDate } from './workspace-location';
import { clearSettingsSection, requestSettingsSection } from './settings-navigation';
import { reviewQueue } from '../core/item-reviews';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import './search-continuity.css';
import {
  Add20Regular,
  Timer20Regular,
  Settings20Regular,
  Keyboard20Regular,
  Search20Regular,
  CheckmarkCircle24Filled,
  Sparkle20Regular,
  PanelLeft20Regular,
  Subtract20Regular,
  Square20Regular,
  Dismiss20Regular,
} from '@fluentui/react-icons';
import { api, isDesktop } from './api';
import { AppContext, Button, Modal, useJournal, type DialogSpec } from './ui';
import { localDate, type Snapshot, type Command } from '../core/types';
import { ModuleErrorBoundary } from './DeferredModule';
import { modules, SearchResults } from './module-registry';
import { DeferredDialogs as Dialogs } from './DeferredDialogs';
import { TimerDock } from './TimerDock';
import { SyncShortcut, SyncFormBoundary } from './SyncSettings';
import { DateContext, SettingsContext, SearchContext } from './WorkspaceContext';

export { modules } from './module-registry';
export default function App() {
  const treePrototype = new URLSearchParams(window.location.search).get('prototype') === 'tree';
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [aiRequest, setAiRequest] = useState<AiWorkspaceRequest | null>(null),
    [aiLayout, setAiLayout] = useState(initialAiLayout),
    [aiSlot, setAiSlot] = useState<HTMLDivElement | null>(null);
  const aiSequence = useRef(0);
  const [handSessions] = useState<HandSessions>(() => new Map());
  const stageRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(new Set<HTMLElement>());
  const [locationRevision, setLocationRevision] = useState(0);
  const [initialLocation] = useState(() => {
    const location = restoreLocation(
      readLocal('journal.location', null),
      localDate(),
      modules.map(m => m.id),
    );
    try {
      if (window.sessionStorage.getItem('journal-open-inbox') === '1') {
        window.sessionStorage.removeItem('journal-open-inbox');
        window.sessionStorage.removeItem('journal-locate');
        return { ...location, view: 'inbox' };
      }
    } catch {}
    return location;
  });
  const [data, setData] = useState<Snapshot | null>(null),
    [view, setView] = useState(treePrototype ? 'projects' : initialLocation.view),
    [daySelection, setDaySelection] = useState({
      date: initialLocation.date,
      followToday: initialLocation.followToday,
    }),
    [dialog, setDialog] = useState<DialogSpec | null>(null),
    [query, setQuery] = useState(''),
    [toast, setToast] = useState<{
      text: string;
      sessionId?: string;
      undo?: Command;
      parallel?: boolean;
    } | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const today = localDate(data?.now),
    date = daySelection.followToday ? today : daySelection.date;
  const activePage = useRef(view);
  activePage.current = view;
  const [receipt, setReceipt] = useState<{ id: string; page: typeof view } | null>(null);
  const receiptId = receipt?.id ?? null;
  const setReceiptId = useCallback(
    (id: string | null) => setReceipt(id ? { id, page: activePage.current } : null),
    [],
  );
  const dismissReceipt = useCallback(() => setReceiptId(null), []);
  const [previewId, setPreviewId] = useState<string | null>(null),
    [previewIds, setPreviewIds] = useState<string[]>([]);
  const previewOrigin = useRef<HTMLElement | null>(null);
  const preview = useCallback((id: string) => {
    previewOrigin.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPreviewIds(old => [...old.filter(x => x !== id), id].slice(-3));
    setPreviewId(id);
  }, []);
  useLayoutEffect(() => {
    if (!previewId || document.querySelector('dialog[open]')) return;
    document
      .querySelector<HTMLButtonElement>(
        '.external-detail-drawer:not([hidden]) .related-return button',
      )
      ?.focus({ preventScroll: true });
  }, [previewId]);
  const dialogRef = useRef(dialog);
  dialogRef.current = dialog;
  const openDialog = useCallback(
    (value: DialogSpec | null) => {
      if (value?.type === 'ai') {
        setAiRequest({ sequence: ++aiSequence.current, itemId: value.id, purpose: value.purpose });
        setSidebarOpen(false);
        return;
      }
      if (value?.type === 'detail' && value.id) {
        preview(value.id);
        return;
      }
      setDialog(value ? { ...value, entry: value.entry ?? operationEntry() } : null);
    },
    [preview],
  );
  const dataRef = useRef(data),
    seq = useRef(0),
    busyRef = useRef(false),
    searchRef = useRef<HTMLInputElement>(null),
    toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  dataRef.current = data;
  const mainRef = useRef<HTMLElement>(null),
    searchOrigin = useRef<HTMLElement | null>(null),
    searchScroll = useRef<{ element: HTMLElement; top: number; left: number }[]>([]),
    returnFromSearch = useRef(false);
  useEffect(() => {
    scrolled.current.clear();
  }, [view, locationRevision]);
  const changeQuery = (value: string) => {
    if (!query && value && mainRef.current) {
      // Track the scroll containers the user actually moved. A search should not measure every cell in the tree.
      const main = mainRef.current;
      scrolled.current = new Set([...scrolled.current].filter(el => main.contains(el)));
      searchScroll.current = [main, ...scrolled.current].map(element => ({
        element,
        top: element.scrollTop,
        left: element.scrollLeft,
      }));
    }
    if (query && !value) {
      returnFromSearch.current = true;
      setSidebarOpen(false);
    }
    if (previewId && value !== query) setPreviewId(null);
    setQuery(value);
  };
  useLayoutEffect(() => {
    if (query || !returnFromSearch.current) return;
    returnFromSearch.current = false;
    for (const { element, top, left } of searchScroll.current) {
      if (element.isConnected) {
        element.scrollTop = top;
        element.scrollLeft = left;
      }
    }
    const target = searchOrigin.current;
    searchOrigin.current = null;
    const frame = requestAnimationFrame(() => {
      if (document.querySelector('dialog[open]')) return;
      if (target?.isConnected && !target.closest('[hidden],[inert]'))
        target.focus({ preventScroll: true });
      else mainRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [!!query]);
  const setDate = useCallback((value: string) => {
    if (validWorkspaceDate(value))
      setDaySelection({ date: value, followToday: value === localDate(dataRef.current?.now) });
  }, []);
  const notify = useCallback(
    (text: string, sessionId?: string, undo?: Command, parallel = false) => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast({ text, sessionId, undo, parallel });
      if (!sessionId) toastTimer.current = setTimeout(() => setToast(null), 6000);
    },
    [],
  );
  const refresh = useCallback(async () => {
    if (busyRef.current) return;
    const n = ++seq.current;
    try {
      const result = await api.snapshot();
      if (n === seq.current) {
        dataRef.current = result;
        setData(result);
        setError('');
      }
    } catch (e) {
      if (n === seq.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void refresh();
    const off = api.onChanged?.(() => void refresh());
    return () => off?.();
  }, [refresh]);
  useEffect(() => {
    if (data)
      writeLocal('journal.location', {
        view,
        date,
        followToday: daySelection.followToday,
        lastSeenDay: today,
      });
  }, [view, date, daySelection.followToday, today, !!data]);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );
  useEffect(
    () =>
      api.onOpenSession?.((id, intent) => {
        void refresh().then(() => {
          if (intent === 'record') openDialog({ type: 'session-record', id });
          else setReceiptId(id);
        });
      }),
    [refresh, openDialog],
  );
  useEffect(
    () =>
      api.onOpenItem?.(id => {
        void refresh().then(() => preview(id));
      }),
    [preview, refresh],
  );
  type ScheduleConfirmation = {
    impact: NonNullable<ReturnType<typeof scheduleImpact>>;
    answer: (ok: boolean) => void;
  };
  const [scheduleConfirmation, setScheduleConfirmation] = useState<ScheduleConfirmation | null>(
    null,
  );
  const pendingSchedule = useRef(false);
  const [timerSaving, setTimerSaving] = useState(false);
  const [timerFailure, setTimerFailure] = useState<{ command: Command; message: string } | null>(
    null,
  );
  const failedTimer = useRef(timerFailure);
  failedTimer.current = timerFailure;
  useEffect(
    () => api.onTimerError?.((command, message) => setTimerFailure({ command, message })),
    [],
  );
  const run = useCallback(
    async (command: Command) => {
      if (busyRef.current || pendingSchedule.current)
        throw new Error('正在保存或等待确认，请稍候。');
      command = routeTimerIntent(command);
      const before = dataRef.current;
      const impact = before ? scheduleImpact(before.state, command, localDate(before.now)) : null;
      if (impact?.conflicts.length) {
        pendingSchedule.current = true;
        const agreed = await new Promise<boolean>(answer =>
          setScheduleConfirmation({ impact, answer }),
        );
        pendingSchedule.current = false;
        if (!agreed) throw Error('保留原安排，修改未保存。');
        command = {
          ...command,
          payload: { ...command.payload, expectedScheduleRevision: before?.revision },
        };
      }
      const timerCommand = isTimerCommand(command.type);
      const failed = failedTimer.current?.command;
      const sameTimer =
        failed?.type === command.type &&
        JSON.stringify(failed.payload) === JSON.stringify(command.payload);
      const requestId = timerCommand
        ? (command.requestId ?? (sameTimer ? failed?.requestId : undefined) ?? crypto.randomUUID())
        : command.requestId;
      const submitted = {
        ...command,
        requestId,
        meta: {
          ...command.meta,
          entry: command.meta?.entry ?? dialogRef.current?.entry ?? operationEntry(),
        },
      };
      busyRef.current = true;
      ++seq.current;
      const waiting = timerCommand
        ? window.setTimeout(() => {
            setBusy(true);
            setTimerSaving(true);
          }, 150)
        : undefined;
      if (!timerCommand) setBusy(true);
      try {
        const result = await api.command(submitted);
        dataRef.current = result;
        setData(result);
        if (timerCommand) {
          setTimerFailure(previous =>
            previous?.command === failed && (sameTimer || requestId === failed?.requestId)
              ? null
              : previous,
          );
        }
        if (command.type === 'focus.stop') {
          const sessionId = command.payload?.sessionId;
          if (typeof sessionId === 'string') setReceiptId(sessionId);
        } else if (
          [
            'focus.start',
            'focus.start-unassigned',
            'focus.switch',
            'focus.resume',
            'hand.start',
          ].includes(command.type)
        )
          setReceiptId(null);
        if (result.focusReminder)
          notify(result.focusReminder, undefined, undefined, result.parallelNoticeOnly === true);
        else if (timerCommand) setToast(current => (current?.parallel ? null : current));
        if (result.itemNotice) notify(result.itemNotice);
        if (result.undoReceipt && impact?.moved.length)
          notify(`已更新 ${impact.moved.length} 个后续事项的日期`, undefined, {
            type: 'history.undo',
            payload: { receipt: result.undoReceipt },
          });
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (timerCommand) setTimerFailure({ command: submitted, message });
        else notify(message);
        throw error;
      } finally {
        if (waiting !== undefined) window.clearTimeout(waiting);
        busyRef.current = false;
        setBusy(false);
        setTimerSaving(false);
      }
    },
    [notify],
  );
  const retryTimer = async () => {
    if (!timerFailure || busyRef.current) return;
    const { command } = timerFailure;
    const id = command.payload?.sessionId;
    if (command.type === 'focus.stop' && typeof id === 'string') {
      busyRef.current = true;
      let latest: Snapshot | null = null;
      try {
        latest = await api.snapshot();
      } catch {
        /* A retry can still work when refresh is unavailable. */
      } finally {
        busyRef.current = false;
      }
      if (latest?.state.sessions.some(record => record.id === id && record.status === 'ended')) {
        dataRef.current = latest;
        setData(latest);
        setTimerFailure(null);
        setReceiptId(id);
        return;
      }
    }
    await run(command);
  };
  useEditActions({ view, query, dialogOpen: !!dialog, data, busy, run, notify });
  const navigate = useCallback(
    (id: string) => {
      if (id !== view || query) recordOperation('navigation.' + id, operationEntry());
      if (id === 'projects' && window.sessionStorage.getItem('journal-locate'))
        setLocationRevision(value => value + 1);
      if (id !== 'settings') clearSettingsSection();
      returnFromSearch.current = false;
      setQuery('');
      setPreviewId(null);
      setView(id);
      setSidebarOpen(false);
    },
    [view, query],
  );
  const shortcuts = useShortcuts(),
    shortcutFocus = useRef(false);
  const pendingSearchFocus = useRef<'select' | 'resume' | null>(null);
  const focusSearch = (input: HTMLInputElement, select: boolean) => {
    if (
      input === searchRef.current &&
      !sidebarOpen &&
      window.matchMedia?.('(max-width: 740px)').matches
    ) {
      pendingSearchFocus.current = select ? 'select' : 'resume';
      setSidebarOpen(true);
      return;
    }
    shortcutFocus.current = true;
    try {
      input.focus();
      if (select) input.select();
    } finally {
      shortcutFocus.current = false;
    }
  };
  useLayoutEffect(() => {
    if (!sidebarOpen || !pendingSearchFocus.current || !searchRef.current) return;
    const request = pendingSearchFocus.current;
    pendingSearchFocus.current = null;
    focusSearch(searchRef.current, request === 'select');
  }, [sidebarOpen]);
  useEffect(() => {
    let intent: 'pointer' | 'tab' | null = null,
      pointerTarget: EventTarget | null = null,
      timer: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      intent = null;
      pointerTarget = null;
      if (timer) clearTimeout(timer);
      timer = undefined;
    };
    const arm = (kind: 'pointer' | 'tab', target: EventTarget | null) => {
      clear();
      intent = kind;
      pointerTarget = target;
      timer = setTimeout(clear, 0);
    };
    const pointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement) arm('pointer', target);
      else if (target instanceof window.Element && !target.closest('button')) {
        const input = target.closest('label')?.querySelector('input');
        if (input) arm('pointer', input);
        else clear();
      } else clear();
    };
    const key = (event: KeyboardEvent) => {
      if (
        event.key === 'Tab' &&
        !event.repeat &&
        !event.isComposing &&
        event.keyCode !== 229 &&
        !event.getModifierState('AltGraph')
      )
        arm('tab', null);
      else clear();
    };
    const focus = (event: FocusEvent) => {
      const allowed = intent === 'tab' || (intent === 'pointer' && event.target === pointerTarget);
      clear();
      if (!allowed || shortcutFocus.current || !(event.target instanceof HTMLInputElement)) return;
      const label = event.target.getAttribute('aria-label');
      if (label === '搜索全部内容') recordOperation('search.open', 'search.global.focus');
      else if (['在事项树中搜索', '搜索笔记', '搜索提醒'].includes(label ?? ''))
        recordOperation('search.open', 'search.current.focus');
    };
    document.addEventListener('pointerdown', pointer, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('focusin', focus);
    return () => {
      clear();
      document.removeEventListener('pointerdown', pointer, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('focusin', focus);
    };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        dialog ||
        document.querySelector('dialog[open],[role="dialog"]') ||
        (e.target instanceof HTMLElement &&
          e.target.closest('[data-shortcut-recorder],[data-ai-workspace]'))
      )
        return;
      if (
        query &&
        searchRef.current &&
        mainRef.current &&
        e.keyCode !== 229 &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        e.target instanceof HTMLElement
      ) {
        const field = searchRef.current,
          fromField = e.target === field;
        const row = e.target.closest<HTMLElement>('.search-page [data-search-item]');
        if (!fromField && !row) return;
        if (fromField && e.key === 'ArrowUp') return;
        const results = mainRef.current.querySelector('.search-page[aria-busy="false"]');
        if (!results || results.closest('[inert],[hidden]')) return;
        const rows = Array.from(results.querySelectorAll<HTMLElement>('[data-search-item]'));
        const position = row ? rows.indexOf(row) : -1;
        if (!rows.length || (!fromField && position < 0)) return;
        e.preventDefault();
        if (position === 0 && e.key === 'ArrowUp') {
          focusSearch(field, false);
          return;
        }
        const next =
          rows[position + (e.key === 'ArrowUp' ? -1 : 1)]?.querySelector<HTMLButtonElement>(
            '.task-link',
          );
        if (next) {
          setSidebarOpen(false);
          next.focus({ preventScroll: true });
          next.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      const action = shortcutAction(e, shortcuts, desktopPlatform());
      if (
        !action ||
        [
          'undo',
          'redo',
          'create-sibling',
          'create-child',
          'rename',
          'toggle-timer',
          'stop-timer',
          'complete',
          'delete',
        ].includes(action)
      )
        return;
      e.preventDefault();
      if (e.repeat) return;
      if (action === 'search-current' || action === 'search-global') {
        const labels: Record<string, string> = {
          projects: '在事项树中搜索',
          inbox: '在事项树中搜索',
          notes: '搜索笔记',
          reminders: '搜索提醒',
        };
        const local =
          !query && action === 'search-current' && labels[view]
            ? mainRef.current?.querySelector<HTMLInputElement>(
                `input[aria-label="${labels[view]}"]`,
              )
            : null;
        const target = local ?? searchRef.current;
        if (target) {
          recordOperation(
            'search.open',
            local ? 'search.current.shortcut' : 'search.global.shortcut',
          );
          focusSearch(target, true);
        }
      } else if (action === 'create') {
        recordOperation('shortcut.invoke', 'shortcut.create');
        withOperationEntry('shortcut.create', () => {
          if (['projects', 'notes', 'reminders', 'inbox'].includes(view) && !query)
            window.dispatchEvent(new Event('journal:new-item'));
          else setDialog({ type: 'task', entry: 'shortcut.create' });
        });
      } else if (action === 'help') {
        recordOperation('shortcut.invoke', 'shortcut.help');
        setDialog({ type: 'shortcuts' });
      } else if (action === 'settings')
        withOperationEntry('shortcut.settings', () => navigate('settings'));
      else if (action === 'quit') {
        if (!busyRef.current) {
          recordOperation('shortcut.invoke', 'shortcut.quit');
          window.dispatchEvent(new Event('journal:quit-request'));
        }
      } else if (action.startsWith('navigate-'))
        withOperationEntry('shortcut.navigation', () => navigate(action.slice(9)));
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [dialog, view, query, shortcuts, navigate, sidebarOpen]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.altKey ||
        dialog
      )
        return;
      if (
        document.querySelector('dialog[open],[role="dialog"]:not([hidden])') ||
        (e.target instanceof HTMLElement &&
          e.target.closest('[data-shortcut-recorder],[data-ai-workspace]'))
      )
        return;
      // A preview can still be open after the user has tabbed back to the results.
      if (previewId) {
        e.preventDefault();
        document
          .querySelector<HTMLButtonElement>(
            '.external-detail-drawer:not([hidden]) .related-return button',
          )
          ?.click();
      } else if (query) {
        e.preventDefault();
        changeQuery('');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [query, dialog, previewId]);
  useEffect(
    () =>
      api.onOpenInbox?.(() => {
        window.sessionStorage.removeItem('journal-locate');
        window.sessionStorage.removeItem('journal-open-inbox');
        navigate('inbox');
      }),
    [navigate],
  );
  const context = React.useMemo(
    () =>
      data
        ? {
            data,
            run,
            dialog: openDialog,
            notify,
            busy,
            date,
            setDate,
            navigate,
            receiptId,
            dismissReceipt,
          }
        : null,
    [data, run, notify, busy, date, navigate, openDialog, receiptId, dismissReceipt],
  );
  const reviewCount = React.useMemo(
    () => (data ? reviewQueue(data.state, localDate(data.now)).length : 0),
    [data?.state, data?.now],
  );
  const currentModule = modules.find(m => m.id === view)!,
    Current = currentModule.View;
  const locatePreview = (id: string) => {
    const task = data?.state.tasks.find(t => t.id === id);
    if (!task || !data) return;
    const target =
      task.itemType === 'note'
        ? 'notes'
        : task.itemType === 'reminder'
          ? 'reminders'
          : task.itemType === 'event'
            ? 'calendar'
            : 'projects';
    setContentScope(data.dataPath, contentGroupId(data.state, id));
    if (target === 'projects') window.sessionStorage.setItem('journal-locate', id);
    else
      window.sessionStorage.setItem(
        'journal-content-locate',
        JSON.stringify({ id, module: target }),
      );
    if (target === 'calendar' && task.eventAt) setDate(localDate(task.eventAt));
    setLocationRevision(n => n + 1);
    navigate(target);
  };
  useEnterMotion(stageRef, query ? 'search' : view);
  return (
    <SyncFormBoundary>
      <div
        className={`application workbench content-navigation ${sidebarOpen ? 'sidebar-open' : ''} ${aiLayout.open ? 'ai-is-open' : ''} ${aiLayout.open && aiLayout.expanded ? 'ai-is-expanded' : ''} ${aiLayout.open && aiLayout.detail ? 'ai-is-detail' : ''}`}
        style={{ '--ai-panel-width': `${aiLayout.width}px` } as React.CSSProperties}
      >
        <header className={`titlebar ${isDesktop ? 'native-titlebar' : ''}`}>
          <div className="brand">
            <CheckmarkCircle24Filled />
            <span>专注记</span>
          </div>
          <button
            className="sidebar-toggle"
            aria-label="显示或收起侧栏"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(v => !v)}
          >
            <PanelLeft20Regular />
          </button>
          <WindowsUpdateButton />
          <Button
            subtle
            className="title-command quick-capture-global"
            title="记录任务、笔记或提醒"
            onClick={() => {
              if (api.capture) void api.capture.open();
              else openDialog({ type: 'task' });
            }}
          >
            <Add20Regular aria-hidden="true" />
            <span>快速记录</span>
          </Button>
          <Button
            subtle
            className="title-command quick-timer-start"
            aria-label={data?.timers.some(timer => !timer.paused) ? '切换到自由计时' : '先计时'}
            disabled={!data || busy}
            title={
              data?.timers.some(t => !t.paused)
                ? '暂停其他计时，开始新一段'
                : '在这里开始计时，结束时再关联事项'
            }
            onMouseDown={e => {
              if (
                e.button === 0 &&
                document.activeElement?.matches('input,textarea,[contenteditable=true]')
              )
                e.preventDefault();
            }}
            onClick={e => {
              if (e.detail > 1) return;
              void run({ type: 'focus.start-unassigned' }).catch(() => {});
            }}
          >
            <Timer20Regular />
            <span>{data?.timers.some(timer => !timer.paused) ? '切换到自由计时' : '先计时'}</span>
          </Button>
          {data?.timers.some(timer => !timer.paused) && (
            <Button
              subtle
              className="title-command free-parallel-start"
              title="并行开始自由计时，其他计时继续运行"
              aria-label="并行开始自由计时"
              disabled={busy}
              onClick={() =>
                void run({ type: 'focus.start-unassigned', payload: { parallel: true } }).catch(
                  () => {},
                )
              }
            >
              ＋ 并行
            </Button>
          )}
          {data?.demo && <span className="demo-badge">测试工作区</span>}
          {!isDesktop && (
            <div className="window-controls">
              <button aria-label="最小化" onClick={() => void api.windowAction('minimize')}>
                <Subtract20Regular />
              </button>
              <button aria-label="最大化" onClick={() => void api.windowAction('maximize')}>
                <Square20Regular />
              </button>
              <button aria-label="关闭窗口" onClick={() => void api.windowAction('close')}>
                <Dismiss20Regular />
              </button>
            </div>
          )}
        </header>
        <div id="rest-workspace" />
        <div className="shell">
          <aside className="sidebar" aria-label="工作区侧栏">
            <label className="search-box top-search">
              <Search20Regular />
              <input
                ref={searchRef}
                value={query}
                onFocus={e => {
                  if (
                    !query &&
                    e.relatedTarget instanceof HTMLElement &&
                    mainRef.current?.contains(e.relatedTarget)
                  )
                    searchOrigin.current = e.relatedTarget;
                }}
                onChange={e => changeQuery(e.target.value)}
                placeholder={
                  shortcuts['search-global']
                    ? `搜索 · ${formatShortcut(shortcuts['search-global'], desktopPlatform())}`
                    : '搜索全部内容'
                }
                aria-label="搜索全部内容"
              />
              {query && (
                <button aria-label="关闭搜索" onClick={() => changeQuery('')}>
                  <Dismiss20Regular />
                </button>
              )}
            </label>
            <nav className="top-navigation" aria-label="主导航">
              {modules
                .filter(m => m.id !== 'settings')
                .map(m => (
                  <button
                    key={m.id}
                    onPointerEnter={() => {
                      if ('preload' in m) void m.preload();
                    }}
                    onFocus={() => {
                      if ('preload' in m) void m.preload();
                    }}
                    aria-label={m.name}
                    title={m.name}
                    className={view === m.id && !query ? 'nav-item selected' : 'nav-item'}
                    aria-current={view === m.id && !query ? 'page' : undefined}
                    onClick={() => withOperationEntry('navigation.primary', () => navigate(m.id))}
                  >
                    <m.icon />
                    <span>{m.name}</span>
                    {m.id === 'review' && reviewCount > 0 && (
                      <small className="nav-count">{reviewCount}</small>
                    )}
                  </button>
                ))}
            </nav>
            <div className="sidebar-content">
              <div id="workspace-sidebar" hidden={!!query} inert={!!query} />
              {query ? (
                <SearchContext />
              ) : view === 'today' ? (
                <DateContext date={date} today={localDate(data?.now)} setDate={setDate} />
              ) : view === 'settings' ? (
                <SettingsContext />
              ) : null}
            </div>
            <div className="sidebar-bottom">
              <div className="sidebar-quick-actions">
                <button
                  className="nav-item"
                  aria-label="AI 助手"
                  onClick={() => openDialog({ type: 'ai' })}
                >
                  <Sparkle20Regular />
                  <span>AI 助手</span>
                  {aiLayout.running && <span className="ai-nav-running" aria-label="AI 正在生成" />}
                </button>
                <SyncShortcut
                  open={() => {
                    requestSettingsSection('sync');
                    navigate('settings');
                  }}
                  notify={notify}
                />
              </div>
              <div className="sidebar-app-actions">
                <button
                  aria-label="设置"
                  title="设置"
                  aria-current={view === 'settings' && !query ? 'page' : undefined}
                  className={view === 'settings' && !query ? 'nav-item selected' : 'nav-item'}
                  onClick={() =>
                    withOperationEntry('navigation.sidebar', () => navigate('settings'))
                  }
                >
                  <Settings20Regular />
                  <span>设置</span>
                </button>
                <button
                  className="sidebar-icon-action"
                  type="button"
                  aria-label="快捷键"
                  title="快捷键"
                  onClick={() => openDialog({ type: 'shortcuts' })}
                >
                  <Keyboard20Regular aria-hidden="true" />
                </button>
                <AppearanceQuickSwitch />
                <QuitControl busy={busy} notify={notify} />
              </div>
            </div>
          </aside>
          {sidebarOpen && (
            <button
              className="sidebar-backdrop"
              aria-label="收起侧栏"
              onClick={() => setSidebarOpen(false)}
            />
          )}
          <main
            ref={mainRef}
            onScrollCapture={e => {
              const el = e.target;
              if (!query && el instanceof HTMLElement && el !== mainRef.current) {
                scrolled.current.add(el);
              }
            }}
            className={`main ${query ? 'is-searching' : ''}`}
            id="main-content"
            tabIndex={-1}
          >
            {error && (
              <div className="error-banner" role="alert">
                {error}
                <Button onClick={() => void refresh()}>重试</Button>
              </div>
            )}
            {data ? (
              <AppContext.Provider value={context!}>
                <HandSessionContext.Provider value={handSessions}>
                  <HandSessionLoader path={data.dataPath} />
                  <JournalClock data={data} refresh={refresh}>
                    <BreakBar />
                    <div
                      ref={stageRef}
                      className="workspace-origin"
                      hidden={aiLayout.open && aiLayout.detail}
                      inert={aiLayout.open && aiLayout.detail}
                    >
                      <div className="workspace-screen" hidden={!!query} inert={!!query}>
                        <ModuleErrorBoundary
                          label={currentModule.name}
                          resetKey={`${view}-${locationRevision}`}
                        >
                          <Current key={`${view}-${locationRevision}`} />
                        </ModuleErrorBoundary>
                      </div>
                      {query && <SearchResults query={query} />}
                    </div>
                    <ModuleErrorBoundary
                      label="AI 助手"
                      resetKey={String(aiRequest?.sequence ?? 0)}
                    >
                      <AiWorkspace
                        request={aiRequest}
                        slot={aiSlot}
                        view={view}
                        onLayout={setAiLayout}
                        onSettings={() => {
                          requestSettingsSection('ai');
                          navigate('settings');
                        }}
                      />
                    </ModuleErrorBoundary>
                    {createPortal(
                      <div className="workbench content-preview-surface">
                        {previewIds.map(id => (
                          <div
                            key={id}
                            className="external-detail-drawer"
                            hidden={previewId !== id}
                            inert={previewId !== id}
                            aria-label="内容预览"
                          >
                            <ModuleErrorBoundary label="关联内容" resetKey={id}>
                              <RelatedDetail
                                id={id}
                                onLocate={locatePreview}
                                onClose={() => {
                                  setPreviewId(current => (current === id ? null : current));
                                  if (previewOrigin.current?.isConnected)
                                    previewOrigin.current.focus({ preventScroll: true });
                                }}
                              />
                            </ModuleErrorBoundary>
                          </div>
                        ))}
                      </div>,
                      document.body,
                    )}
                    {dialog && (
                      <Dialogs key={`${dialog.type}-${dialog.id ?? 'new'}`} spec={dialog} />
                    )}
                    {(view !== 'today' ||
                      date !== localDate(data.now) ||
                      query ||
                      (aiLayout.open && aiLayout.detail)) && <LiveDock />}
                    {receipt?.page === view &&
                      (view !== 'today' ||
                        query ||
                        date !== today ||
                        (aiLayout.open && aiLayout.detail)) && <FocusFinish floating />}
                  </JournalClock>
                </HandSessionContext.Provider>
              </AppContext.Provider>
            ) : (
              !error && <div className="loading">正在打开工作日志…</div>
            )}
          </main>
          <div ref={setAiSlot} className="ai-workspace-slot" hidden={!aiLayout.open} />
        </div>

        {timerSaving && (
          <div className="app-timer-status" role="status">
            正在保存计时…
          </div>
        )}
        {timerFailure && !timerSaving && (
          <div className="app-timer-status" role="alert">
            <span>计时操作未保存 · {timerFailure.message}</span>
            <Button subtle disabled={busy} onClick={() => void retryTimer().catch(() => {})}>
              重试计时操作
            </Button>
            <Button subtle aria-label="关闭计时错误" onClick={() => setTimerFailure(null)}>
              <Dismiss20Regular />
            </Button>
          </div>
        )}
        {scheduleConfirmation && (
          <Modal
            title="确认日期冲突"
            onClose={() => {
              scheduleConfirmation.answer(false);
              setScheduleConfirmation(null);
            }}
          >
            <p>下面的安排需要你决定。继续保存会保留固定截止和已经约定的时段。</p>
            <ul>
              {scheduleConfirmation.impact.conflicts.map(({ task, reason }) => (
                <li key={task.id}>
                  <strong>{task.title}</strong> · {reason}
                </li>
              ))}
            </ul>
            {scheduleConfirmation.impact.moved.length > 0 && (
              <p>还会更新 {scheduleConfirmation.impact.moved.length} 个后续事项的可调整日期。</p>
            )}
            <footer className="modal-actions">
              <Button
                onClick={() => {
                  scheduleConfirmation.answer(false);
                  setScheduleConfirmation(null);
                }}
              >
                保留原安排
              </Button>
              <Button
                primary
                onClick={() => {
                  scheduleConfirmation.answer(true);
                  setScheduleConfirmation(null);
                }}
              >
                保存并保留固定安排
              </Button>
            </footer>
          </Modal>
        )}
        {toast &&
          !(toast.parallel && view === 'today' && !query && date === today && !aiLayout.detail) && (
            <div className="toast" role="status">
              <span>{toast.text}</span>
              {toast.undo && (
                <button
                  className="toast-action"
                  disabled={busy}
                  onClick={() =>
                    void run(toast.undo!)
                      .then(() => notify('已撤销这次调整'))
                      .catch(() => {})
                  }
                >
                  撤销
                </button>
              )}
              {toast.sessionId && (
                <button
                  className="toast-action"
                  onClick={() => {
                    openDialog({ type: 'session-record', id: toast.sessionId });
                    setToast(null);
                  }}
                >
                  查看本次记录
                </button>
              )}
              <button aria-label="关闭提示" onClick={() => setToast(null)}>
                <Dismiss20Regular />
              </button>
            </div>
          )}
      </div>
    </SyncFormBoundary>
  );
}

function LiveDock() {
  const { data, busy, run, setDate, navigate, dialog } = useJournal();
  return data.timers.length ? (
    <TimerDock
      data={data}
      busy={busy}
      run={run}
      onOpen={taskId => {
        if (taskId === null) {
          setDate(localDate(data.now));
          navigate('today');
          return;
        }
        void run({ type: 'task.select', payload: { id: taskId } })
          .then(() => {
            setDate(localDate(data.now));
            navigate('today');
          })
          .catch(() => {});
      }}
    />
  ) : null;
}
