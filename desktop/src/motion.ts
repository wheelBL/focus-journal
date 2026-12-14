import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { motionAllowed } from './appearance';

type Pace = 'feedback' | 'surface' | 'reflow';
type Timing = Record<Pace, number> & { easing: string };
const timings = new WeakMap<Document, Timing>();
const active = new Map<HTMLElement, Animation>();
export const FLIP_LIMITS = { maxVisibleRows: 12, maxDistancePx: 480, minDistancePx: 1 } as const;

/** CSS minification may turn 185ms into .185s. WAAPI and setTimeout take milliseconds. */
export function motionDurationMs(css: string): number {
  const match = /^(\d*\.?\d+)(ms|s)$/i.exec(css.trim());
  if (!match) return 0;
  const duration = Number(match[1]) * (match[2].toLowerCase() === 's' ? 1000 : 1);
  return Number.isFinite(duration) ? duration : 0;
}

// CSS and WAAPI consume the same tokens. No geometry or style reads on timer ticks.
function timing(doc: Document) {
  let value = timings.get(doc);
  if (!value) {
    const s = doc.defaultView!.getComputedStyle(doc.documentElement);
    const duration = (name: Pace) => motionDurationMs(s.getPropertyValue('--motion-' + name));
    value = {
      feedback: duration('feedback'),
      surface: duration('surface'),
      reflow: duration('reflow'),
      easing: s.getPropertyValue('--motion-ease').trim() || 'ease-out',
    };
    timings.set(doc, value);
  }
  return value;
}
function animate(element: HTMLElement, frames: Keyframe[], pace: Pace) {
  const previous = active.get(element);
  previous?.cancel();
  const t = timing(element.ownerDocument);
  if (!element.isConnected || !element.animate || !t[pace]) return;
  const animation = element.animate(frames, { duration: t[pace], easing: t.easing });
  active.set(element, animation);
  const deadline = window.setTimeout(() => {
    if (active.get(element) === animation) animation.cancel();
  }, t[pace] + 50);
  const forget = () => {
    window.clearTimeout(deadline);
    if (active.get(element) === animation) active.delete(element);
  };
  void animation.finished.then(forget, forget);
  return animation;
}
if (typeof window !== 'undefined')
  window.addEventListener('journal:appearance', () => {
    if (!motionAllowed()) {
      for (const animation of active.values()) animation.cancel();
      active.clear();
    }
  });
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      for (const animation of active.values()) animation.cancel();
      active.clear();
    }
  });

/** Keep one mounted surface through a reversible entrance or exit. */
export function useDisclosureMotion(ref: RefObject<HTMLElement | null>, open: boolean) {
  const [retained, setRetained] = useState(open),
    wasOpen = useRef(open);
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const closing = wasOpen.current && !open;
    wasOpen.current = open;
    if (!open && !closing) return;
    if (open) setRetained(true);
    const previous = active.get(panel);
    const opacity = previous
      ? Number(panel.ownerDocument.defaultView!.getComputedStyle(panel).opacity)
      : open
        ? 0.6
        : 1;
    const finish = () => {
      if (!open) setRetained(false);
    };
    if (!motionAllowed() || !panel.animate) {
      previous?.cancel();
      finish();
      return;
    }
    const animation = animate(panel, [{ opacity }, { opacity: open ? 1 : 0 }], 'surface');
    if (!animation) {
      finish();
      return;
    }
    let current = true;
    const settle = () => {
      if (current) finish();
    };
    void animation.finished.then(settle, settle);
    return () => {
      current = false;
    };
  }, [ref, open]);
  return open || retained;
}

/** Identity changes only. Fast repeated navigation never resets a legible screen to zero opacity. */
export function useEnterMotion(ref: RefObject<HTMLElement | null>, identity: unknown) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !motionAllowed() || !el.animate || el.closest('[hidden],[inert]')) return;
    const from = active.has(el)
      ? Math.max(0.82, Number(el.ownerDocument.defaultView!.getComputedStyle(el).opacity) || 0)
      : 0.82;
    animate(el, [{ opacity: from }, { opacity: 1 }], 'surface');
  }, [identity, ref]);
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (el) active.get(el)?.cancel();
    };
  }, [ref]);
}

type Position = {
  element: HTMLElement;
  left: number;
  top: number;
  width: number;
  height: number;
  indent: number;
  completed: boolean;
};
type Options = {
  signature: string;
  completed: ReadonlySet<string>;
  enabled: boolean;
  dragging: boolean;
  completedSignature: string;
};
const still = { x: 0, y: 0 };
function offset(el: HTMLElement) {
  if (!active.has(el)) return still;
  const transform = el.ownerDocument.defaultView!.getComputedStyle(el).transform;
  if (!transform || transform === 'none') return still;
  const matrix = new DOMMatrixReadOnly(transform);
  return { x: matrix.m41, y: matrix.m42 };
}
function ghostFor(row: Position) {
  // Only create anything when an actual visible task disappears on completion.
  // Copy the label, never an interactive subtree, duplicate IDs or editor state.
  const ghost = document.createElement('div');
  ghost.className = 'motion-completed-ghost';
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  const mark = document.createElement('span');
  mark.textContent = '✓';
  const name = document.createElement('span');
  name.textContent = row.element.querySelector('.tree-title>.editable-value')?.textContent ?? '';
  ghost.append(mark, name);
  Object.assign(ghost.style, {
    left: row.left + 'px',
    top: row.top + 'px',
    width: row.width + 'px',
    height: row.height + 'px',
    paddingLeft: row.indent + 28 + 'px',
  });
  return ghost;
}

/** Only visible rows in small outlines participate. Measure all endpoints before any animation writes. */
export function useOutlineMotion(ref: RefObject<HTMLDivElement | null>, options: Options) {
  const previous = useRef(new Map<string, Position>()),
    lastViewport = useRef(''),
    ghosts = useRef(new Map<string, HTMLElement>());
  const { signature, completed, completedSignature, enabled, dragging } = options;
  const reset = (pane: HTMLElement | null) => {
    previous.current.clear();
    lastViewport.current = '';
    for (const [element, animation] of active)
      if (pane?.contains(element)) {
        animation.cancel();
        active.delete(element);
      }
    for (const ghost of ghosts.current.values()) {
      active.get(ghost)?.cancel();
      ghost.remove();
    }
    ghosts.current.clear();
  };
  useLayoutEffect(() => {
    const pane = ref.current;
    if (
      !pane ||
      !enabled ||
      dragging ||
      !motionAllowed() ||
      !pane.animate ||
      pane.closest('[hidden],[inert]')
    ) {
      if (previous.current.size || ghosts.current.size) reset(pane);
      return;
    }
    const box = pane.getBoundingClientRect();
    if (!box.height || !box.width) {
      reset(pane);
      return;
    }
    const viewport = [
      box.left,
      box.top,
      box.width,
      box.height,
      pane.scrollTop,
      pane.scrollLeft,
    ].join('/');
    if (viewport !== lastViewport.current) {
      reset(pane);
      lastViewport.current = viewport;
    }
    const old = previous.current,
      next = new Map<string, Position>(),
      effects: (() => void)[] = [];
    const nodes = pane.querySelectorAll<HTMLElement>('[data-outline-id],.inline-creator');
    for (const el of nodes) {
      const rect = el.getBoundingClientRect();
      const translation = offset(el),
        left = rect.left - translation.x,
        top = rect.top - translation.y;
      if (top + rect.height <= box.top || top >= box.bottom || !rect.height) continue;
      const id = el.dataset.outlineId ?? 'new-item',
        before = old.get(id),
        creator = el.matches('.inline-creator');
      const name = el.querySelector<HTMLElement>('.tree-name') ?? el;
      const indent = parseFloat(name.style.paddingLeft) || 0;
      next.set(id, {
        element: el,
        left,
        top,
        width: rect.width,
        height: rect.height,
        indent,
        completed: completed.has(id),
      });
      if (ghosts.current.has(id))
        effects.push(() => {
          const g = ghosts.current.get(id);
          if (g) {
            active.get(g)?.cancel();
            g.remove();
            ghosts.current.delete(id);
          }
        });
      // Keep the input and its caret at the final text position while the marker
      // moves from the previous level. Interruptions inherit the current offset.
      if (creator) {
        const marker = el.querySelector<HTMLElement>('.draft-marker');
        if (marker && before && before.indent !== indent) {
          const dx = before.indent + offset(marker).x - indent;
          if (
            Math.abs(dx) >= FLIP_LIMITS.minDistancePx &&
            Math.abs(dx) <= FLIP_LIMITS.maxDistancePx
          )
            effects.push(() =>
              animate(
                marker,
                [{ transform: 'translateX(' + dx + 'px)' }, { transform: 'none' }],
                'reflow',
              ),
            );
        } else if (!before)
          effects.push(() => animate(el, [{ opacity: 0.45 }, { opacity: 1 }], 'surface'));
        continue;
      }
      if (
        !old.size ||
        (el.contains(document.activeElement) &&
          document.activeElement?.matches(
            'input:not([type=checkbox]),textarea,[contenteditable=true]',
          ))
      )
        continue;
      if (before?.element === el) {
        if (Math.hypot(before.left - left, before.top - top) >= FLIP_LIMITS.minDistancePx) {
          const dx = before.left + translation.x - left,
            dy = before.top + translation.y - top;
          if (Math.hypot(dx, dy) <= Math.min(FLIP_LIMITS.maxDistancePx, box.height))
            effects.push(() =>
              animate(
                el,
                [{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }],
                'reflow',
              ),
            );
          else effects.push(() => active.get(el)?.cancel());
        }
        if (Math.abs(before.indent - indent) >= FLIP_LIMITS.minDistancePx) {
          const part = name;
          const dx = before.indent + offset(part).x - indent;
          effects.push(() =>
            animate(part, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], 'reflow'),
          );
        }
      } else
        effects.push(() =>
          animate(
            el,
            [
              { opacity: 0.25, transform: 'translateY(-3px)' },
              { opacity: 1, transform: 'none' },
            ],
            'surface',
          ),
        );
    }
    let exits = 0;
    for (const [id, position] of old) {
      if (
        next.has(id) ||
        position.completed ||
        !completed.has(id) ||
        position.element.isConnected ||
        exits >= 3 ||
        position.top < box.top ||
        position.top + position.height > box.bottom
      )
        continue;
      exits++;
      effects.push(() => {
        const ghost = ghostFor(position);
        (pane.closest('.tree-page') ?? pane).append(ghost);
        ghosts.current.set(id, ghost);
        const animation = animate(
          ghost,
          [
            { opacity: 0.9, transform: 'none' },
            { opacity: 0, transform: 'translateX(4px)' },
          ],
          'surface',
        );
        const remove = () => {
          if (ghosts.current.get(id) === ghost) ghosts.current.delete(id);
          ghost.remove();
        };
        if (animation) void animation.finished.then(remove, remove);
        else remove();
      });
    }
    if (effects.length > FLIP_LIMITS.maxVisibleRows) {
      reset(pane);
      previous.current = next;
      lastViewport.current = viewport;
      return;
    }
    previous.current = next;
    effects.forEach(start => start());
  }, [ref, signature, completedSignature, enabled, dragging]);
  useLayoutEffect(() => {
    if (!enabled) return;
    const pane = ref.current;
    const clear = () => {
      if (previous.current.size || ghosts.current.size) reset(pane);
    };
    // Scrolling, resizing and a changed motion preference invalidate old screen coordinates.
    pane?.addEventListener('scroll', clear, { passive: true });
    window.addEventListener('resize', clear);
    window.addEventListener('journal:appearance', clear);
    return () => {
      pane?.removeEventListener('scroll', clear);
      window.removeEventListener('resize', clear);
      window.removeEventListener('journal:appearance', clear);
      clear();
    };
  }, [ref, enabled]);
}
