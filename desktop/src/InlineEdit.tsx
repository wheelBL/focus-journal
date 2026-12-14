import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { elementEntry, recordOperation, withOperationEntry } from './operation-entry';
import { primaryModifier, shortcutLabel } from './platform';
import { inlineDrafts, type InlineSurface } from './inline-drafts';

type Props = {
  workspace: string;
  entity: string;
  field: string;
  surface?: InlineSurface;
  label: string;
  value: string;
  empty?: string;
  type?: string;
  multiline?: boolean;
  onSave: (v: string) => Promise<unknown>;
  editSignal?: number;
  onSelect?: (event?: React.MouseEvent) => void;
  double?: boolean;
  disabled?: boolean;
  displayValue?: string;
  editShortcut?: string | null;
  editSignalEntry?: string;
  cancelOperation?: string;
};
export function EditValue(props: Props) {
  // Remount only when switching to a different record/field through the same inspector element.
  return (
    <InlineField key={JSON.stringify([props.workspace, props.entity, props.field])} {...props} />
  );
}
function InlineField({
  workspace,
  entity,
  field,
  surface = 'detail',
  label,
  value,
  empty = '点击填写',
  type = 'text',
  multiline = false,
  onSave,
  editSignal = 0,
  onSelect,
  double = false,
  disabled = false,
  displayValue,
  editShortcut,
  editSignalEntry,
  cancelOperation,
}: Props) {
  const id = JSON.stringify([entity, field]),
    store = inlineDrafts(workspace);
  const subscribe = useCallback((fn: () => void) => store.watch(id, fn), [store, id]),
    snapshot = useCallback(() => store.get(id), [store, id]);
  const draft = useSyncExternalStore(subscribe, snapshot),
    editing = draft?.surface === surface;
  const input = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null),
    trigger = useRef<HTMLButtonElement>(null),
    lastSignal = useRef(editSignal);
  const requestFocus = useRef(false),
    returnFocus = useRef<{ row: HTMLElement | null } | null>(null);
  const open = (source?: string) => {
    const current = store.get(id);
    if (disabled || current?.pending) return;
    requestFocus.current = true;
    if (surface === 'tree') store.activateTreeEditor(id, entity);
    store.set(id, {
      base: current?.base ?? value,
      text: current?.text ?? value,
      surface,
      entry: source ?? (trigger.current ? elementEntry(trigger.current) : 'workspace'),
      error: current?.error ?? '',
      pending: false,
    });
  };
  useEffect(() => {
    if (editSignal !== lastSignal.current) {
      lastSignal.current = editSignal;
      if (editSignal) open(editSignalEntry);
    }
  }, [editSignal]);
  useLayoutEffect(() => {
    if (editing && requestFocus.current) {
      requestFocus.current = false;
      const el = input.current;
      if (el && !el.closest('[hidden],[inert]')) {
        el.focus({ preventScroll: true });
        if (type === 'text' && draft.text === draft.base) el.select();
      }
    }
    if (!editing && returnFocus.current) {
      const { row } = returnFocus.current;
      returnFocus.current = null;
      if (
        document.activeElement === document.body ||
        document.activeElement === document.documentElement
      ) {
        const next = row?.isConnected ? row : trigger.current;
        if (next?.isConnected && !next.closest('[hidden],[inert]'))
          next.focus({ preventScroll: true });
      }
    }
  });
  function close(restore: boolean) {
    if (restore && input.current?.isConnected && document.activeElement === input.current) {
      returnFocus.current = { row: input.current.closest<HTMLElement>('[data-outline-id]') };
    }
    store.set(id, null);
  }
  const save = async (explicit = false) => {
    const current = store.get(id);
    if (!current || current.surface !== surface || current.pending) return;
    if (current.text === value || current.text === current.base) {
      close(explicit);
      return;
    }
    // Never let leaving a field silently overwrite a value changed elsewhere since editing began.
    if (!explicit && value !== current.base) return;
    const pending = { ...current, pending: true, error: '' };
    store.set(id, pending);
    try {
      await withOperationEntry(current.entry, () => onSave(current.text));
      if (store.get(id) === pending) close(explicit);
    } catch (e) {
      if (store.get(id) === pending)
        store.set(id, {
          ...current,
          pending: false,
          error: e instanceof Error ? e.message : String(e),
        });
    }
  };
  const keys = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    const current = store.get(id);
    if (!current || current.surface !== surface) return;
    if (current.pending) {
      if (e.key === 'Escape' || e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (cancelOperation && current.text !== value)
        recordOperation(cancelOperation, current.entry, 'cancelled');
      close(true);
    } else if (e.key === 'Enter' && (!multiline || primaryModifier(e))) {
      e.preventDefault();
      void save(true);
    }
  };
  if (editing) {
    const conflict = value !== draft.base && draft.text !== value && draft.text !== draft.base;
    const common = {
      ref: (el: HTMLInputElement | HTMLTextAreaElement | null) => {
        input.current = el;
      },
      'aria-label': label,
      value: draft.text,
      readOnly: draft.pending,
      onFocus: () => {
        if (surface === 'tree') store.activateTreeEditor(id, entity);
      },
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const current = store.get(id);
        if (current && !current.pending && current.surface === surface)
          store.set(id, { ...current, text: e.target.value, error: '' });
      },
      onKeyDown: keys,
      onBlur: () => void save(),
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
      maxLength: multiline ? 2000 : type === 'text' ? 120 : undefined,
    };
    return (
      <span className="inline-editor" aria-busy={draft.pending}>
        {multiline ? (
          <textarea {...common} rows={3} />
        ) : (
          <input
            {...common}
            type={type}
            min={type === 'number' ? 1 : undefined}
            max={type === 'number' ? 1440 : undefined}
          />
        )}
        <span className="inline-edit-help" role={draft.error || conflict ? 'alert' : 'status'}>
          {draft.pending
            ? '正在保存…'
            : draft.error ||
              (conflict
                ? '原值已在别处更新。' +
                  shortcutLabel(
                    multiline ? 'Ctrl+Enter 应用草稿 · Esc 放弃' : 'Enter 应用草稿 · Esc 放弃',
                  )
                : shortcutLabel(
                    multiline ? 'Ctrl+Enter 保存 · Esc 取消' : 'Enter 保存 · Esc 取消',
                  ))}
        </span>
      </span>
    );
  }
  return (
    <button
      ref={trigger}
      disabled={disabled || draft?.pending}
      className={`editable-value ${!value ? 'empty-value' : ''}`}
      title={`${label}${double ? ` · 双击或 ${editShortcut ?? 'Enter'} 编辑` : ' · 点击编辑'}`}
      aria-label={`${label}：${value || '未填写'}`}
      onClick={e => {
        e.stopPropagation();
        onSelect?.(e);
        if (!double) open();
      }}
      onDoubleClick={e => {
        e.stopPropagation();
        open();
      }}
    >
      {value ? (displayValue ?? value) : empty}
    </button>
  );
}
