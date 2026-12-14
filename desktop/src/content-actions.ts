import { useEffect, useEffectEvent, useRef, type KeyboardEvent } from 'react';
import { isMac } from './platform';

export function draftSaveHint() {
  return isMac() ? '草稿已保留 · ⌘Enter 保存' : '草稿已保留 · Ctrl+Enter 保存';
}

/** The keyboard path uses the same validation, disabled state and submit handler as a click. */
export function editorKeys(event: KeyboardEvent<HTMLFormElement>, cancel?: () => void) {
  if (event.defaultPrevented) return;
  if (
    event.nativeEvent.isComposing ||
    event.nativeEvent.keyCode === 229 ||
    event.getModifierState('AltGraph')
  ) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') event.preventDefault();
    return;
  }
  if (
    event.key === 'Escape' &&
    cancel &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  ) {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) cancel();
    return;
  }
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat || event.altKey || event.shiftKey) return;
  const submit = event.currentTarget.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit && !submit.matches(':disabled')) event.currentTarget.requestSubmit(submit);
}

/** The toolbar, empty state and new-item shortcut all open the same draft. */
export function useContentCreate(open: () => void, close: () => void) {
  const trigger = useRef<HTMLButtonElement>(null);
  const create = () => {
    open();
    // A draft may already be open when the shortcut is pressed again.
    trigger.current
      ?.closest('.content-page')
      ?.querySelector<HTMLInputElement>('.content-detail-pane > .content-new-form input')
      ?.focus();
  };
  const openFromShortcut = useEffectEvent(create);
  useEffect(() => {
    window.addEventListener('journal:new-item', openFromShortcut);
    return () => window.removeEventListener('journal:new-item', openFromShortcut);
  }, []);
  const cancel = () => {
    close();
    trigger.current?.focus({ preventScroll: true });
  };
  return { create, cancel, trigger };
}
