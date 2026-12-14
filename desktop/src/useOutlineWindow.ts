import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
/** The same value drives CSS, virtual spacers and keyboard scrolling. */
export const OUTLINE_ROW_HEIGHT = 36;
export function useOutlineWindow(
  ids: string[],
  pane: RefObject<HTMLDivElement | null>,
  extraAfter: string | null,
  extra: RefObject<HTMLFormElement | null>,
  selected: string | null,
  pinned: string | null,
) {
  // Above roughly three typical viewports, keep only the viewport and its overscan.
  const enabled = ids.length > 64,
    extraIndex = useMemo(() => (extraAfter ? ids.indexOf(extraAfter) : -1), [ids, extraAfter]),
    selectedIndex = useMemo(() => (selected ? ids.indexOf(selected) : -1), [ids, selected]);
  const pinnedIndex = useMemo(() => (pinned ? ids.indexOf(pinned) : -1), [ids, pinned]);
  const [position, setPosition] = useState({ top: 0, height: 600 }),
    [extraHeight, setExtraHeight] = useState(0),
    frame = useRef<number | undefined>(undefined);
  // Keep several spare rows on both ends. Pixel-by-pixel scrolling stays native;
  // Smaller batches keep each frame cheap while rows stay ahead of the wheel.
  const previous = useRef(position);
  const update = () => {
    const el = pane.current;
    if (!el || !enabled) return;
    const top = Math.floor(el.scrollTop / 128) * 128,
      height = el.clientHeight || 600;
    if (previous.current.top === top && previous.current.height === height) return;
    previous.current = { top, height };
    setPosition(previous.current);
  };
  useLayoutEffect(() => {
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    if (pane.current) observer.observe(pane.current);
    return () => observer.disconnect();
  }, [enabled]);
  const extraTop = (extraIndex + 1) * OUTLINE_ROW_HEIGHT;
  const itemAt = (top: number) =>
    Math.floor(
      (top - (extraIndex >= 0 && top > extraTop ? Math.min(extraHeight, top - extraTop) : 0)) /
        OUTLINE_ROW_HEIGHT,
    );
  const start = enabled ? Math.max(0, Math.min(ids.length - 1, itemAt(position.top) - 7)) : 0,
    end = enabled ? Math.min(ids.length, itemAt(position.top + position.height) + 10) : ids.length;
  useLayoutEffect(() => {
    const el = extra.current;
    if (!el) {
      if (extraIndex < 0) setExtraHeight(0);
      return;
    }
    let height = el.getBoundingClientRect().height;
    setExtraHeight(height);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const next = el.getBoundingClientRect().height;
      if (next === height) return;
      // Recognition chips may appear after the initial focus scroll. Only reveal
      // a growing, active draft, never pull back a reader scrolling elsewhere.
      const viewport = pane.current;
      if (
        next > height &&
        viewport &&
        next < viewport.clientHeight &&
        el.contains(document.activeElement)
      ) {
        const bounds = el.getBoundingClientRect(),
          visible = viewport.getBoundingClientRect();
        if (
          bounds.top >= visible.top &&
          bounds.top < visible.bottom &&
          bounds.bottom > visible.bottom
        )
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      height = next;
      setExtraHeight(next);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [extraAfter, start, end, extra, pane]);
  const reveal = (id: string) => {
    const at = ids.indexOf(id),
      el = pane.current;
    if (at < 0 || !el) return;
    const top = at * OUTLINE_ROW_HEIGHT + (extraIndex >= 0 && at > extraIndex ? extraHeight : 0);
    if (top < el.scrollTop || top + OUTLINE_ROW_HEIGHT > el.scrollTop + el.clientHeight) {
      el.scrollTop = Math.max(0, top - el.clientHeight / 3);
      update();
    }
  };
  useLayoutEffect(() => {
    if (enabled && extraAfter) reveal(extraAfter);
  }, [extraAfter, enabled]);
  useLayoutEffect(() => {
    if (
      enabled &&
      pane.current &&
      pane.current.scrollTop > ids.length * OUTLINE_ROW_HEIGHT + extraHeight
    ) {
      pane.current.scrollTop = 0;
      update();
    }
  }, [ids.length, extraHeight, enabled]);
  useLayoutEffect(
    () => () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    },
    [],
  );
  // Keep a selected editor and the inline creation form mounted even if the wheel moves far away.
  // Flat, keyed children let React preserve the very same input when it re-enters the viewport.
  const slots = useMemo(() => {
    const result: (number | { gap: number; height: number })[] = [],
      ranges = [[start, end]];
    for (const keep of [pinnedIndex, extraIndex])
      if (keep >= 0 && (keep < start || keep >= end)) ranges.push([keep, keep + 1]);
    ranges.sort((a, b) => a[0] - b[0]);
    let cursor = 0;
    for (const [a, b] of ranges) {
      if (b <= cursor) continue;
      if (a > cursor) result.push({ gap: cursor, height: (a - cursor) * OUTLINE_ROW_HEIGHT });
      for (let i = Math.max(cursor, a); i < b; i++) result.push(i);
      cursor = b;
    }
    if (cursor < ids.length)
      result.push({ gap: cursor, height: (ids.length - cursor) * OUTLINE_ROW_HEIGHT });
    return result;
  }, [start, end, pinnedIndex, extraIndex, ids.length]);
  // A large tree still needs a Tab stop when its passive selection is outside the mounted window.
  const selectedMounted =
    selectedIndex >= 0 &&
    ((selectedIndex >= start && selectedIndex < end) ||
      selectedIndex === pinnedIndex ||
      selectedIndex === extraIndex);
  const tabStop = selectedMounted
    ? selected
    : ids[enabled ? Math.min(ids.length - 1, itemAt(position.top) + 3) : 0];
  return {
    enabled,
    slots,
    tabStop,
    reveal,
    onScroll: () => {
      if (!enabled || frame.current !== undefined) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = undefined;
        update();
      });
    },
  };
}
