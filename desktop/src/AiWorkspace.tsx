import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AiPurpose } from '../core/ai-assistant-types';
import { AiAssistant } from './AiAssistant';
import { RelatedDetail } from './RelatedDetail';
import { readLocal, writeLocal } from './workspace-state';
import './ai-workspace.css';

export type AiWorkspaceRequest = { sequence: number; itemId?: string; purpose?: AiPurpose };
export type AiWorkspaceLayout = {
  open: boolean;
  expanded: boolean;
  detail: boolean;
  width: number;
  running: boolean;
};
export const initialAiLayout: AiWorkspaceLayout = {
  open: false,
  expanded: false,
  detail: false,
  width: 480,
  running: false,
};

/** Owns workspace placement only. Conversation, proposals and drafts stay in AiAssistant. */
export function AiWorkspace({
  request,
  slot,
  view,
  onLayout,
  onSettings,
}: {
  request: AiWorkspaceRequest | null;
  slot: HTMLElement | null;
  view: string;
  onLayout: (layout: AiWorkspaceLayout) => void;
  onSettings: () => void;
}) {
  const [open, setOpen] = useState(false),
    [expanded, setExpanded] = useState(false),
    [running, setRunning] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null),
    [visited, setVisited] = useState<string[]>([]);
  const [maxWidth, setMaxWidth] = useState(() =>
    Math.max(380, Math.min(700, Math.floor(window.innerWidth * 0.44))),
  );
  const [width, setWidth] = useState(() => {
    const saved = readLocal('journal.ai-panel-width', 480);
    return typeof saved === 'number' && Number.isFinite(saved)
      ? Math.max(380, Math.min(700, saved))
      : 480;
  });
  const origin = useRef<HTMLElement | null>(null),
    lastView = useRef(view),
    drag = useRef<{
      id: number;
      x: number;
      start: number;
      last: number;
      initial: string;
      max: number;
      host: HTMLElement;
      handle: HTMLDivElement;
      frame: number | null;
    } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (request) {
      origin.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setDetailId(null);
      setOpen(true);
    }
  }, [request?.sequence]);
  useEffect(() => {
    if (lastView.current !== view) {
      lastView.current = view;
      setDetailId(null);
    }
  }, [view]);
  useLayoutEffect(
    () => onLayout({ open, expanded, detail: !!detailId, width, running }),
    [open, expanded, detailId, width, running, onLayout],
  );
  const savedWidth = useRef(width);
  useEffect(() => {
    if (savedWidth.current !== width) {
      savedWidth.current = width;
      writeLocal('journal.ai-panel-width', width);
    }
  }, [width]);
  const focusComposer = useCallback(() => {
    requestAnimationFrame(() =>
      panelRef.current
        ?.querySelector<HTMLTextAreaElement>('textarea[aria-label="给 AI 的问题"]')
        ?.focus({ preventScroll: true }),
    );
  }, []);
  const back = () => {
    setDetailId(null);
    setOpen(true);
    focusComposer();
  };
  const close = () => {
    const target = origin.current;
    setOpen(false);
    setDetailId(null);
    requestAnimationFrame(() => {
      if (target?.isConnected && !target.closest('[hidden],[inert]'))
        target.focus({ preventScroll: true });
    });
  };
  const showItem = (id: string) => {
    setVisited(ids => [...ids.filter(x => x !== id), id].slice(-3));
    setDetailId(id);
    setExpanded(false);
  };
  const clampWidth = (next: number, max: number) => Math.max(380, Math.min(max, Math.round(next)));
  // Preview directly in the grid. Persist one width when released; cancellation restores the previous preference.
  const finishDrag = useCallback((commit: boolean, position?: number) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (d.frame !== null) cancelAnimationFrame(d.frame);
    if (position !== undefined) d.last = clampWidth(d.start + d.x - position, d.max);
    if (commit && d.last !== d.start) {
      d.host.style.setProperty('--ai-panel-width', d.last + 'px');
      d.handle.setAttribute('aria-valuenow', String(d.last));
      setWidth(d.last);
    } else {
      if (d.initial) d.host.style.setProperty('--ai-panel-width', d.initial);
      else d.host.style.removeProperty('--ai-panel-width');
      d.handle.setAttribute('aria-valuenow', String(d.start));
    }
    if (d.handle.hasPointerCapture(d.id)) d.handle.releasePointerCapture(d.id);
  }, []);
  useLayoutEffect(() => {
    const resize = () => {
      finishDrag(false);
      setMaxWidth(Math.max(380, Math.min(700, Math.floor(window.innerWidth * 0.44))));
    };
    if (!open || expanded) finishDrag(false);
    else {
      resize();
      window.addEventListener('resize', resize);
    }
    return () => {
      window.removeEventListener('resize', resize);
      finishDrag(false);
    };
  }, [open, expanded, finishDrag, slot]);
  if (!request) return null;
  return (
    <>
      <div className="ai-related-pane" hidden={!open || !detailId} inert={!open || !detailId}>
        {visited.map(id => (
          <div
            className="ai-related-page"
            key={id}
            hidden={detailId !== id}
            inert={detailId !== id}
          >
            <RelatedDetail id={id} onClose={back} rootBackLabel="返回 AI 对话" />
          </div>
        ))}
      </div>
      {slot &&
        createPortal(
          <div
            ref={panelRef}
            className="ai-workspace-frame"
            data-ai-workspace
            hidden={!open}
            inert={!open}
          >
            <div
              className="ai-workspace-resizer"
              role="separator"
              aria-label="调整 AI 助手宽度"
              aria-orientation="vertical"
              aria-valuenow={Math.min(width, maxWidth)}
              aria-valuemin={380}
              aria-valuemax={maxWidth}
              tabIndex={0}
              onKeyDown={event => {
                if (event.key === 'Escape' && drag.current) {
                  event.preventDefault();
                  event.stopPropagation();
                  finishDrag(false);
                  return;
                }
                if (
                  !drag.current &&
                  ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
                ) {
                  event.preventDefault();
                  event.stopPropagation();
                  setWidth(
                    event.key === 'Home'
                      ? 380
                      : event.key === 'End'
                        ? maxWidth
                        : clampWidth(
                            Math.min(width, maxWidth) + (event.key === 'ArrowLeft' ? 20 : -20),
                            maxWidth,
                          ),
                  );
                }
              }}
              onPointerDown={event => {
                if (event.button !== 0 || drag.current) return;
                const handle = event.currentTarget,
                  host = handle.closest<HTMLElement>('.application'),
                  max = maxWidth;
                if (!host) return;
                const start = clampWidth(slot.getBoundingClientRect().width || width, max);
                drag.current = {
                  id: event.pointerId,
                  x: event.clientX,
                  start,
                  last: start,
                  initial: host.style.getPropertyValue('--ai-panel-width'),
                  max,
                  host,
                  handle,
                  frame: null,
                };
                handle.focus({ preventScroll: true });
                handle.setPointerCapture(event.pointerId);
                event.preventDefault();
              }}
              onPointerMove={event => {
                const d = drag.current;
                if (!d || event.pointerId !== d.id) return;
                d.last = clampWidth(d.start + d.x - event.clientX, d.max);
                if (d.frame === null)
                  d.frame = requestAnimationFrame(() => {
                    d.frame = null;
                    if (drag.current !== d) return;
                    d.host.style.setProperty('--ai-panel-width', d.last + 'px');
                    d.handle.setAttribute('aria-valuenow', String(d.last));
                  });
              }}
              onPointerUp={event => {
                if (drag.current?.id === event.pointerId) finishDrag(true, event.clientX);
              }}
              onPointerCancel={event => {
                if (drag.current?.id === event.pointerId) finishDrag(false);
              }}
              onLostPointerCapture={event => {
                if (drag.current?.id === event.pointerId) finishDrag(false);
              }}
            />
            <AiAssistant
              open={open}
              requestSequence={request.sequence}
              itemId={request.itemId}
              initialPurpose={request.purpose}
              onClose={close}
              onSettings={() => {
                close();
                onSettings();
              }}
              onOpenItem={showItem}
              expanded={expanded}
              onExpandChange={setExpanded}
              onBusyChange={setRunning}
            />
          </div>,
          slot,
        )}
    </>
  );
}
