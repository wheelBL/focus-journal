import { recordOperation } from './operation-entry';
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

function anchorPanel(panel: HTMLDivElement, trigger: HTMLButtonElement) {
  const viewport = window.visualViewport,
    margin = 8,
    gap = 4;
  const x = viewport?.offsetLeft ?? 0,
    y = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? window.innerWidth,
    height = viewport?.height ?? window.innerHeight;
  const anchor = trigger.getBoundingClientRect();
  const above = Math.max(0, anchor.top - y - margin - gap),
    below = Math.max(0, y + height - anchor.bottom - margin - gap);
  panel.style.setProperty('--action-popover-width', `${Math.max(0, width - 2 * margin)}px`);
  const contentHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
  const openBelow = contentHeight <= below || below >= above;
  panel.style.maxHeight = `${openBelow ? below : above}px`;
  const { width: panelWidth, height: panelHeight } = panel.getBoundingClientRect();
  panel.style.left = `${Math.max(x + margin, Math.min(anchor.right - panelWidth, x + width - margin - panelWidth))}px`;
  panel.style.top = `${openBelow ? anchor.bottom + gap : anchor.top - gap - panelHeight}px`;
}

/** A small disclosure of secondary actions; fields retain ordinary Tab behavior. */
export function ActionPopover({
  label,
  children,
  entry,
  className = '',
}: {
  label: string;
  entry: 'notes.more' | 'reminders.more' | 'items.inspector.more' | 'items.view-options';
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false),
    root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null),
    id = useId();
  useLayoutEffect(() => {
    const node = panel.current,
      anchor = trigger.current;
    if (!open || !node?.showPopover || !anchor) return;
    // The native top layer lets this disclosure escape scroll clipping without moving it out of the Tab sequence.
    node.dataset.nativePopover = ''; // Keep the anchored geometry through the short CSS exit.
    node.showPopover();
    const place = () => anchorPanel(node, anchor);
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !node.contains(event.target)) place();
    };
    place();
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place);
    resize?.observe(node);
    resize?.observe(anchor);
    const visible =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) setOpen(false);
          });
    visible?.observe(anchor);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    return () => {
      if (node.matches(':popover-open')) node.hidePopover();
      resize?.disconnect();
      visible?.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return (
    <div
      ref={root}
      className={`action-popover ${className}`}
      onKeyDown={event => {
        if (
          event.key === 'Escape' &&
          open &&
          !event.nativeEvent.isComposing &&
          event.nativeEvent.keyCode !== 229 &&
          !event.defaultPrevented
        ) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }
      }}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node))
          setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="subtle"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          recordOperation(open ? 'options.close' : 'options.open', entry);
          setOpen(value => !value);
        }}
      >
        {label}
        <span className="disclosure-chevron" aria-hidden="true" />
      </button>
      <div
        id={id}
        ref={panel}
        className="action-popover-panel"
        popover="manual"
        role="group"
        aria-label={label}
        hidden={!open}
        inert={!open}
        onClick={event => {
          const button = (event.target as HTMLElement).closest('button');
          if (button && !button.disabled) {
            const returnFocus = event.currentTarget.contains(document.activeElement);
            setOpen(false);
            if (returnFocus) trigger.current?.focus({ preventScroll: true });
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
