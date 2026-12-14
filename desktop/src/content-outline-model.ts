import { branchIds, outlineIndex, outlinePath } from '../core/outline';
import type { JournalState, Task } from '../core/types';

/** Renderer snapshots are immutable. Keep derived data out of service writes and sync. */
const cache = new WeakMap<JournalState, ReturnType<typeof build>>();
function build(state: JournalState) {
  const index = outlineIndex(state),
    hidden = new Set<string>(),
    paths = new Map<string, string>();
  for (const node of index.ordered) {
    const item = node.record as Task;
    if (item.deletedAt || item.archived || (node.parentId && hidden.has(node.parentId)))
      hidden.add(node.id);
  }
  const visible = state.tasks.filter(
    item => !hidden.has(item.id) && !item.deletedAt && !item.archived,
  );
  return {
    index,
    items(id: string | null) {
      if (!id) return visible;
      const branch = branchIds(index, id);
      return visible.filter(item => branch.has(item.id));
    },
    path(id: string) {
      let result = paths.get(id);
      if (result === undefined) {
        result = outlinePath(index, id)
          .map(node => node.title)
          .join(' / ');
        paths.set(id, result);
      }
      return result;
    },
  };
}
export function contentOutline(state: JournalState) {
  let model = cache.get(state);
  if (!model) {
    model = build(state);
    cache.set(state, model);
  }
  return model;
}
