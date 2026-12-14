import { useLayoutEffect, useState } from 'react';

/** Scroll positions live in memory while moving. Flush the last position on rest or departure. */
export function useScrollSave() {
  const [save] = useState(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: (() => void) | undefined;
    function flush() {
      clearTimeout(timer);
      timer = undefined;
      const write = pending;
      pending = undefined;
      write?.();
    }
    return {
      flush,
      schedule(write: () => void) {
        pending = write;
        clearTimeout(timer);
        timer = setTimeout(flush, 180);
      },
    };
  });
  useLayoutEffect(() => {
    const visibility = () => {
      if (document.hidden) save.flush();
    };
    window.addEventListener('pagehide', save.flush);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('pagehide', save.flush);
      document.removeEventListener('visibilitychange', visibility);
      save.flush();
    };
  }, [save]);
  return save;
}
