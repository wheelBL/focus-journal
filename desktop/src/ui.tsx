import { withOperationEntry, elementEntry } from './operation-entry';
import { AppContext, LiveAppContext } from './journal-context';
export { AppContext, type AppContextValue, type DialogSpec } from './journal-context';
import { isDateDeadline } from '../core/deadlines';
import React, { useContext } from 'react';
import { Dismiss20Regular } from '@fluentui/react-icons';
import { localDate, type Command, type Snapshot, type Task } from '../core/types';
import { outlineIndex, outlinePath } from '../core/outline';
/** Revision-only journal context (safe by default; never re-renders every second). */
export function useJournal() {
  return useContext(AppContext);
}
export const useWorkspaceJournal = useJournal;
/** Per-second ticking journal overlay. Restricted to live clock/timer readouts only. */
export function useLiveJournal() {
  const context = useContext(AppContext),
    live = useContext(LiveAppContext);
  return live ?? context;
}
export const minuteText = (ms: number) => {
  if (ms < 60000) return ms < 1000 ? '0 分钟' : `${Math.floor(ms / 1000)} 秒`;
  if (ms < 3600000) return `${Math.round(ms / 6000) / 10} 分钟`;
  const minutes = Math.round(ms / 60000),
    hours = Math.floor(minutes / 60),
    remainder = minutes % 60;
  return remainder ? `${hours} 小时 ${remainder} 分钟` : `${hours} 小时`;
};
export const timerText = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};
export const timeText = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '时间未指定';
export const localDateTimeInput = (value: string | null | undefined) =>
  value ? `${localDate(value)}T${timeText(value)}` : '';
export const deadlineText = (value: string | null | undefined) =>
  value
    ? isDateDeadline(value)
      ? `${value} 前`
      : `${localDate(value)} ${timeText(value)}`
    : '未设置';
export const deadlineInputValue = (value: string | null | undefined) =>
  value ? (isDateDeadline(value) ? value : localDateTimeInput(value)) : '';
export const deadlinePayload = (value: string) =>
  value ? (isDateDeadline(value) ? value : new Date(value).toISOString()) : null;
export const dateLabel = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  });
export const projectName = (data: Snapshot, task: Task) =>
  outlinePath(outlineIndex(data.state), task.id)
    .filter(n => n.kind === 'project' && n.id !== task.id)
    .map(n => n.title)
    .join(' / ') || '最外层';
export function Button({
  children,
  primary = false,
  subtle = false,
  className = '',
  onClick,
  ...props
}: React.ComponentPropsWithRef<'button'> & { primary?: boolean; subtle?: boolean }) {
  return (
    <button
      {...props}
      onClick={
        onClick
          ? event => withOperationEntry(elementEntry(event.currentTarget), () => onClick(event))
          : undefined
      }
      className={`${primary ? 'primary' : subtle ? 'subtle' : 'secondary'} ${className}`}
    >
      {children}
    </button>
  );
}
export function Field({
  label,
  children,
  hint,
}: React.PropsWithChildren<{ label: string; hint?: string }>) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Empty({
  title,
  text,
  children,
}: React.PropsWithChildren<{ title: string; text: string }>) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
  busy = false,
}: React.PropsWithChildren<{
  title: string;
  onClose: () => void;
  wide?: boolean;
  busy?: boolean;
}>) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const latest = React.useRef({ onClose, busy });
  latest.current = { onClose, busy };
  const close = () => {
    if (!latest.current.busy) latest.current.onClose();
  };
  React.useEffect(() => {
    const el = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    el?.showModal();
    if (
      el &&
      (!(document.activeElement instanceof HTMLElement) ||
        !el.contains(document.activeElement) ||
        document.activeElement === el)
    ) {
      const target =
        el.querySelector<HTMLElement>(
          '[data-autofocus]:not(:disabled),[autofocus]:not(:disabled),input:not([type=checkbox]):not(:disabled),textarea:not(:disabled),select:not(:disabled)',
        ) ??
        el.querySelector<HTMLElement>('button:not(:disabled)') ??
        el;
      target.focus({ preventScroll: true });
    }
    const cancel = (e: Event) => {
      e.preventDefault();
      close();
    };
    el?.addEventListener('cancel', cancel);
    return () => {
      const active = document.activeElement;
      const shouldRestore =
        !active || active === document.body || Boolean(el && el.contains(active));
      el?.removeEventListener('cancel', cancel);
      el?.close();
      const after = document.activeElement;
      if (
        shouldRestore &&
        opener &&
        opener !== el &&
        opener.isConnected &&
        !opener.closest('[hidden],[inert]') &&
        !document.querySelector('dialog[open]') &&
        (!after || after === document.body || after === el)
      ) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={wide ? 'modal wide' : 'modal'}
      aria-label={title}
      aria-busy={busy}
      onClick={e => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close();
        }
      }}
    >
      <header>
        <h2>{title}</h2>
        <Button subtle type="button" disabled={busy} aria-label="关闭" onClick={close}>
          <Dismiss20Regular />
        </Button>
      </header>
      {children}
    </dialog>
  );
}
