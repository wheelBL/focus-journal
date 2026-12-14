import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { api } from './api';
import {
  changeNowDoing,
  emptyNowDoing,
  parseNowDoing,
  handRemoval,
  type HandRemoval,
  type NowDoingBridge,
  type NowDoingChange,
  type NowDoingList,
} from '../core/now-doing';

/** One window-scoped controller per journal. Navigation does not cancel a pending save. */
class HandSession {
  draft = '';
  editing: string | null = null;
  edits = new Map<string, string>();
  removed: HandRemoval[] = [];
  list: NowDoingList | null = null;
  saving = false;
  readFailed = false;
  error = '';
  private loading = false;
  private writeVersion = 0;
  private revision = 0;
  private listeners = new Set<() => void>();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.revision;
  touch() {
    this.revision++;
    for (const fn of this.listeners) fn();
  }
  async read(store: NowDoingBridge) {
    if (this.loading || this.saving) return;
    const at = this.writeVersion;
    this.loading = true;
    this.readFailed = false;
    try {
      const list = await store.read();
      if (at === this.writeVersion) this.list = list;
    } catch {
      if (at === this.writeVersion) this.readFailed = true;
    } finally {
      this.loading = false;
      this.touch();
    }
  }
  async change(store: NowDoingBridge, action: NowDoingChange) {
    if (!this.list || this.saving) return false;
    ++this.writeVersion;
    this.saving = true;
    this.error = '';
    this.touch();
    const receipt = action.type === 'remove' ? handRemoval(this.list, action.id) : null;
    try {
      const next = await store.change(action);
      if (receipt) this.removed = [...this.removed.slice(-9), receipt];
      if (action.type === 'restore')
        this.removed = this.removed.filter(item => item.entry.id !== action.removal.entry.id);
      if (action.type === 'choose') for (const removed of this.removed) removed.first = false;
      if (action.type === 'add' && this.draft === action.text) this.draft = '';
      if (action.type === 'edit' && (this.edits.get(action.id) ?? action.text) === action.text) {
        this.edits.delete(action.id);
        if (this.editing === action.id) this.editing = null;
      }
      this.list = next;
      this.readFailed = false;
      return true;
    } catch (error) {
      this.error = error instanceof Error ? error.message : '清单未保存，请重试。';
      return false;
    } finally {
      this.saving = false;
      this.touch();
    }
  }
}
export type HandSessions = Map<string, HandSession>;
export const HandSessionContext = createContext<HandSessions | null>(null);
export function useHandSession(path: string) {
  const sessions = useContext(HandSessionContext);
  const [session] = useState(() => {
    const existing = sessions?.get(path);
    if (existing) return existing;
    const value = new HandSession();
    sessions?.set(path, value);
    return value;
  });
  useSyncExternalStore(session.subscribe, session.snapshot);
  return session;
}

/** Device-only titles are read here, never copied into the journal snapshot. */
export function useHandStore(path: string) {
  const session = useHandSession(path);
  const store = useMemo<NowDoingBridge>(
    () =>
      api.nowDoing ?? {
        read: async () => {
          const saved = window.localStorage.getItem(`journal.now-doing.${path}`);
          return saved === null ? emptyNowDoing() : parseNowDoing(saved);
        },
        change: async action => {
          const key = `journal.now-doing.${path}`,
            saved = window.localStorage.getItem(key),
            next = changeNowDoing(
              saved === null ? emptyNowDoing() : parseNowDoing(saved),
              action,
              () => window.crypto.randomUUID(),
            );
          window.localStorage.setItem(key, JSON.stringify(next));
          return next;
        },
      },
    [path],
  );
  useEffect(() => {
    if (!session.list) void session.read(store);
  }, [session, store]);
  return { session, store };
}
export function HandSessionLoader({ path }: { path: string }) {
  useHandStore(path);
  return null;
}
