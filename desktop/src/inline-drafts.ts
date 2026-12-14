export type InlineSurface = 'tree' | 'detail' | 'tags';
export interface InlineDraft {
  base: string;
  text: string;
  surface: InlineSurface;
  entry: string;
  pending: boolean;
  error: string;
}
const stores = new WeakMap<Window, Map<string, InlineDrafts>>();

/** Only dirty user input is stored on disk. A pending IPC request and its lock are window local. */
export class InlineDrafts {
  private fields = new Map<string, InlineDraft>();
  private listeners = new Map<string, Set<() => void>>();
  // A selection can differ from the row being edited (restored drafts and roving keyboard focus).
  // This identifies the one tree editor in use. Ordinary keystrokes do not notify the whole list.
  private activeField: { key: string; row: string } | null = null;
  private activeListeners = new Set<() => void>();
  activeTreeRow = () => this.activeField?.row ?? null;
  watchActiveTreeRow = (fn: () => void) => {
    this.activeListeners.add(fn);
    return () => {
      this.activeListeners.delete(fn);
    };
  };
  activateTreeEditor(key: string, row: string) {
    if (this.activeField?.key === key) return;
    const changed = this.activeField?.row !== row;
    this.activeField = { key, row };
    if (changed) for (const fn of this.activeListeners) fn();
  }
  private storageKey: string;
  constructor(path: string) {
    this.storageKey = 'journal.inline-drafts.' + path;
    try {
      const rows: unknown = JSON.parse(window.localStorage.getItem(this.storageKey) ?? '[]');
      if (Array.isArray(rows))
        for (const row of rows) {
          if (!Array.isArray(row) || typeof row[0] !== 'string') continue;
          const d = row[1];
          if (
            d &&
            typeof d.base === 'string' &&
            typeof d.text === 'string' &&
            d.text !== d.base &&
            ['tree', 'detail', 'tags'].includes(d.surface)
          ) {
            this.fields.set(row[0], {
              base: d.base,
              text: d.text,
              surface: d.surface,
              entry: 'workspace',
              pending: false,
              error: '',
            });
          }
        }
    } catch {
      /* Storage can be unavailable. Edits still survive navigation in this window. */
    }
  }
  get = (id: string) => this.fields.get(id) ?? null;
  watch(id: string, notify: () => void) {
    const group = this.listeners.get(id) ?? new Set<() => void>();
    group.add(notify);
    this.listeners.set(id, group);
    return () => {
      group.delete(notify);
      if (!group.size) this.listeners.delete(id);
    };
  }
  set(id: string, next: InlineDraft | null) {
    const previous = this.get(id);
    if (previous === next) return;
    if (next) this.fields.set(id, next);
    else this.fields.delete(id);
    if (this.activeField?.key === id && next?.surface !== 'tree') {
      this.activeField = null;
      for (const fn of this.activeListeners) fn();
    }
    if (
      ((previous && previous.text !== previous.base) || (next && next.text !== next.base)) &&
      (next?.text !== previous?.text ||
        next?.base !== previous?.base ||
        next?.surface !== previous?.surface)
    )
      this.persist();
    this.listeners.get(id)?.forEach(fn => fn());
  }
  private persist() {
    try {
      const dirty = [...this.fields]
        .filter(([, d]) => d.text !== d.base)
        .map(([id, { base, text, surface }]) => [id, { base, text, surface }]);
      if (dirty.length) window.localStorage.setItem(this.storageKey, JSON.stringify(dirty));
      else window.localStorage.removeItem(this.storageKey);
    } catch {
      /* An unavailable disk cache must not prevent an actual journal save. */
    }
  }
}
export function inlineDrafts(path: string) {
  let windows = stores.get(window);
  if (!windows) {
    windows = new Map();
    stores.set(window, windows);
  }
  let store = windows.get(path);
  if (!store) {
    store = new InlineDrafts(path);
    windows.set(path, store);
  }
  return store;
}
