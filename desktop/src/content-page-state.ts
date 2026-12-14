import { useCallback, useEffect, useRef, useState } from 'react';
import type { JournalState, Task } from '../core/types';
import { contentOutline } from './content-outline-model';
import { outlineIndex } from '../core/outline';
import { isGroup } from '../core/item-kind';
import { writeLocal } from './workspace-state';

function readMemory<T>(key: string, fallback: T, allowNull: boolean): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null && !allowNull ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

/** Write at the edit boundary so a module unmount never drops a draft. */
export function useContentMemory<T>(key: string, initial: T) {
  const allowNull = initial === null;
  const [value, setValue] = useState<T>(() => readMemory(key, initial, allowNull));
  const current = useRef(value);
  useEffect(() => {
    const sync = (event: Event) => {
      if ((event as CustomEvent).detail === key) {
        current.current = readMemory(key, current.current, allowNull);
        setValue(current.current);
      }
    };
    window.addEventListener('journal:content-memory', sync);
    return () => window.removeEventListener('journal:content-memory', sync);
  }, [key, allowNull]);
  const update = useCallback(
    (next: T | ((previous: T) => T)) => {
      const previous = readMemory(key, current.current, allowNull),
        result = typeof next === 'function' ? (next as (p: T) => T)(previous) : next;
      current.current = result;
      writeLocal(key, result);
      setValue(result);
      window.dispatchEvent(new CustomEvent('journal:content-memory', { detail: key }));
    },
    [key, allowNull],
  );
  return [value, update] as const;
}

/** A saved cache follows the journal; an unsaved field survives external changes. */
export function useContentDraft<T extends object>(
  key: string,
  source: T,
  fields: readonly (keyof T)[],
) {
  type Stored = T & { __base?: Partial<T> };
  const initial = {
    ...source,
    __base: Object.fromEntries(fields.map(field => [field, source[field]])),
  } as Stored;
  const [stored, setStored] = useContentMemory<Stored>(key, initial);
  const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const reconcile = (previous: Stored): Stored => {
    const next = { ...previous };
    const base: Partial<T> = { ...previous.__base };
    for (const field of fields) {
      // Legacy drafts have no base: preserve differing text rather than guess it was saved.
      if (!previous.__base || !(field in previous.__base)) {
        base[field] = source[field];
        continue;
      }
      if (equal(previous[field], previous.__base[field]) || equal(previous[field], source[field])) {
        next[field] = source[field];
        base[field] = source[field];
      }
    }
    next.__base = base;
    return next;
  };
  const draft = reconcile(stored),
    serialized = JSON.stringify(draft);
  useEffect(() => {
    if (serialized !== JSON.stringify(stored)) setStored(draft);
  }, [serialized]);
  const update = (next: T | ((previous: T) => T)) =>
    setStored(previous => ({
      ...previous,
      ...(typeof next === 'function' ? (next as (p: T) => T)(previous) : next),
    }));
  const saved = (value: Partial<T>) =>
    setStored(previous => {
      const next = { ...previous };
      const base: Partial<T> = { ...previous.__base };
      for (const field of fields)
        if (field in value) {
          if (equal(previous[field], draft[field])) next[field] = value[field] as T[keyof T];
          base[field] = value[field];
        }
      return { ...next, __base: base };
    });
  const conflict = fields.some(
    field =>
      !equal(draft[field], draft.__base?.[field]) &&
      !equal(source[field], draft.__base?.[field]) &&
      !equal(draft[field], source[field]),
  );
  const dirty = fields.some(field => !equal(draft[field], source[field]));
  return [draft as T, update, saved, conflict, dirty] as const;
}

export function useContentMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
export function scopeItems(state: JournalState, scopeId: string | null) {
  return contentOutline(state).items(scopeId);
}
export function itemPath(state: JournalState, id: string) {
  return contentOutline(state).path(id);
}
export function groupChoices(state: JournalState, excludeInbox = false) {
  const index = outlineIndex(state),
    paths = new Map<string, string>(),
    hidden = new Set<string>(),
    choices: { id: string; path: string }[] = [];
  // Build paths once in parent-first order and omit destinations the write would reject.
  for (const node of index.ordered) {
    const task = node.record as Task;
    const closed =
      'status' in task && !isGroup(task) && task.status !== 'open' && task.status !== 'handed-off';
    if (
      task.deletedAt ||
      task.archived ||
      closed ||
      (excludeInbox && node.id === 'inbox') ||
      (node.parentId && hidden.has(node.parentId))
    ) {
      hidden.add(node.id);
      continue;
    }
    const parent = node.parentId ? paths.get(node.parentId) : '',
      path = parent ? `${parent} / ${node.title}` : node.title;
    paths.set(node.id, path);
    if ((isGroup(task) || task.isProject) && task.status === 'open')
      choices.push({ id: node.id, path });
  }
  return choices;
}
export function useContentLocate(module: 'notes' | 'reminders', select: (id: string) => void) {
  useEffect(() => {
    try {
      const value = JSON.parse(window.sessionStorage.getItem('journal-content-locate') ?? 'null');
      if (value?.module === module && typeof value.id === 'string') {
        window.sessionStorage.removeItem('journal-content-locate');
        select(value.id);
      }
    } catch {}
  }, []);
}
