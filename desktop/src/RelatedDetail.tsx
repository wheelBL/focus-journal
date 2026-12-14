export { NoteTaskCreator } from './NoteTaskCreator';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { contentOutline } from './content-outline-model';
import { ItemInspectorBase } from './ItemInspectorBase';
import { useWorkspaceJournal, Button } from './ui';

/** Each visited detail stays mounted, preserving editor drafts and reading positions. */
export function RelatedDetail({
  id,
  onClose,
  onLocate,
  rootBackLabel = '返回原内容',
}: {
  id: string;
  onClose: () => void;
  onLocate?: (id: string) => void;
  rootBackLabel?: string;
}) {
  const { data, run, dialog } = useWorkspaceJournal(),
    index = useMemo(() => contentOutline(data.state).index, [data.state]);
  const [stack, setStack] = useState([id]),
    [tabs, setTabs] = useState<Record<string, 'details' | 'records' | 'review'>>({});
  const shell = useRef<HTMLElement>(null),
    origins = useRef(new Map<string, HTMLElement>()),
    nextFocus = useRef<HTMLElement | 'back' | null>(null);
  const active = stack[stack.length - 1];
  const returnTo = (at: number) => {
    nextFocus.current = origins.current.get(stack[at + 1]) ?? 'back';
    for (const item of stack.slice(at + 1)) origins.current.delete(item);
    setStack(stack.slice(0, at + 1));
  };
  const open = (next: string) => {
    if (next === active) return;
    const at = stack.indexOf(next);
    if (at >= 0) {
      returnTo(at);
      return;
    }
    const origin = document.activeElement;
    if (origin instanceof HTMLElement && shell.current?.contains(origin))
      origins.current.set(next, origin);
    nextFocus.current = 'back';
    setStack([...stack, next]);
  };
  const back = () => (stack.length > 1 ? returnTo(stack.length - 2) : onClose());
  useLayoutEffect(() => {
    const target = nextFocus.current;
    nextFocus.current = null;
    if (!target || shell.current?.closest('[hidden],[inert]')) return;
    const fallback = shell.current?.querySelector<HTMLButtonElement>('.related-return button');
    (target !== 'back' && target.isConnected && !target.closest('[hidden],[inert]')
      ? target
      : fallback
    )?.focus({ preventScroll: true });
  }, [stack]);
  return (
    <section
      ref={shell}
      className="related-detail"
      aria-label="关联内容详情"
      onKeyDown={e => {
        if (
          e.defaultPrevented ||
          e.nativeEvent.isComposing ||
          e.nativeEvent.keyCode === 229 ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey
        )
          return;
        if ((e.altKey && e.key === 'ArrowLeft') || (!e.altKey && e.key === 'Escape')) {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) back();
        }
      }}
    >
      <div className="related-return">
        <Button aria-label={stack.length > 1 ? '返回上一内容' : rootBackLabel} onClick={back}>
          ← {stack.length > 1 ? '返回上一内容' : rootBackLabel}
        </Button>
        {onLocate && index.nodes.has(active) && (
          <Button subtle onClick={() => onLocate(active)}>
            前往所在位置
          </Button>
        )}
      </div>
      {stack.map((itemId, at) => {
        const node = index.nodes.get(itemId);
        return (
          <div
            key={`${at}:${itemId}`}
            className="related-detail-page"
            hidden={at !== stack.length - 1}
            inert={at !== stack.length - 1}
          >
            {node ? (
              <ItemInspectorBase
                node={node}
                index={index}
                tab={tabs[itemId] ?? 'details'}
                setTab={tab => setTabs(previous => ({ ...previous, [itemId]: tab }))}
                onRelated={open}
                onClose={back}
                onSelect={open}
                onEdit={() => {}}
                onStart={() =>
                  run({ type: 'focus.start', payload: { taskId: itemId, skipEstimate: true } })
                }
                onStop={async () => {
                  const sessionId = data.timers.find(t => t.taskId === itemId)?.sessionId;
                  if (sessionId) {
                    await run({ type: 'focus.stop', payload: { sessionId } });
                  }
                }}
                onPatch={(field, value) =>
                  run({ type: 'outline.patch', payload: { id: itemId, field, value } })
                }
              />
            ) : (
              <p>
                关联内容已不存在。<Button onClick={back}>返回</Button>
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}
