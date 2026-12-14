import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

type State = { saving: boolean; error: string };
type Entry = { state: State; listeners: Set<() => void> };
const idle: State = { saving: false, error: '' };
const sources = new WeakMap<Window, Map<string, Entry>>();
function source(key: string) {
  let byKey = sources.get(window);
  if (!byKey) {
    byKey = new Map();
    sources.set(window, byKey);
  }
  let entry = byKey.get(key);
  if (!entry) {
    entry = { state: idle, listeners: new Set() };
    byKey.set(key, entry);
  }
  return entry;
}

/** One in-flight creation per draft location. Its status survives workspace navigation. */
export function useCaptureWrite(key: string) {
  const subscribe = useCallback(
    (notify: () => void) => {
      const entry = source(key);
      entry.listeners.add(notify);
      return () => {
        entry.listeners.delete(notify);
        if (!entry.listeners.size && entry.state === idle) sources.get(window)?.delete(key);
      };
    },
    [key],
  );
  const read = useCallback(() => sources.get(window)?.get(key)?.state ?? idle, [key]);
  const state = useSyncExternalStore(subscribe, read);
  const notify = (next: State) => {
    const entry = source(key);
    entry.state = next;
    for (const listener of entry.listeners) listener();
    if (!entry.listeners.size && next === idle) sources.get(window)?.delete(key);
  };
  const locked = () => read().saving;
  const clearError = () => {
    if (read().error && !locked()) notify(idle);
  };
  const perform = async (work: () => Promise<unknown>) => {
    if (locked()) return false;
    notify({ saving: true, error: '' });
    try {
      await work();
      notify(idle);
      return true;
    } catch (e) {
      notify({ saving: false, error: e instanceof Error ? e.message : String(e) });
      return false;
    }
  };
  return { ...state, locked, perform, clearError };
}

const destinations = new WeakMap<Window, Map<string, (id: string) => void>>();
/** Deliver a creation receipt to the editor that is visible when the write finishes. */
export function useCaptureReceipt(key: string, onSaved: (id: string) => void) {
  const latest = useRef(onSaved);
  latest.current = onSaved;
  useLayoutEffect(() => {
    const host = window;
    let routes = destinations.get(host);
    if (!routes) {
      routes = new Map();
      destinations.set(host, routes);
    }
    const receive = (id: string) => latest.current(id);
    routes.set(key, receive);
    return () => {
      if (routes.get(key) === receive) routes.delete(key);
    };
  }, [key]);
  return (id: string) => (destinations.get(window)?.get(key) ?? onSaved)(id);
}
