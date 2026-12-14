import { outlineIndex } from '../core/outline';
import type { JournalState, Task, Note } from '../core/types';

export interface SearchItem {
  task: Task;
  path: string;
  tags: string[];
  title: string;
  text: string;
  hidden: boolean;
  spentMs: number;
}
export interface SearchNote {
  note: Note;
  text: string;
  hidden: boolean;
}
/** One shared outline and lookup pass per journal change, never one tree per result. */
export function searchIndex(state: JournalState) {
  const outline = outlineIndex(state),
    tags = new Map(state.tags.map(t => [t.id, t.name])),
    paths = new Map<string, string>(),
    hidden = new Map<string, boolean>();
  for (const node of outline.ordered) {
    const parent = node.parentId ? outline.nodes.get(node.parentId) : undefined;
    const parentPath = parent ? (paths.get(parent.id) ?? '') : '';
    paths.set(
      node.id,
      parent ? [parentPath, parent.title].filter(Boolean).join(' / ') : parentPath,
    );
    hidden.set(
      node.id,
      !!(node.record as Task).deletedAt ||
        !!node.record.archived ||
        !!(node.parentId && hidden.get(node.parentId)),
    );
  }
  const items: SearchItem[] = state.tasks.map(task => {
    const path = paths.get(task.id) || '最外层',
      names = (task.tagIds ?? []).map(id => tags.get(id) ?? '');
    return {
      task,
      path,
      tags: names,
      title: task.title.trim().toLocaleLowerCase(),
      text: `${task.title} ${task.description ?? ''} ${path} ${names.join(' ')}`.toLocaleLowerCase(),
      hidden: hidden.get(task.id) ?? false,
      spentMs: outline.stats.get(task.id)?.ownMs ?? 0,
    };
  });
  const notes: SearchNote[] = state.notes.map(note => ({
    note,
    text: note.text.toLocaleLowerCase(),
    hidden: !!note.taskId && !!hidden.get(note.taskId),
  }));
  return { items, notes, outline };
}
export function searchMatches(
  index: ReturnType<typeof searchIndex>,
  query: string,
  includeHidden = false,
) {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return { items: [], notes: [] };
  // Rank before pagination so a large matching branch cannot bury a direct title hit.
  // Preserve source order inside each bucket without sorting the entire journal.
  const exact: SearchItem[] = [],
    prefix: SearchItem[] = [],
    title: SearchItem[] = [],
    context: SearchItem[] = [];
  for (const item of index.items) {
    if (!includeHidden && item.hidden) continue;
    if (item.title === q) exact.push(item);
    else if (item.title.startsWith(q)) prefix.push(item);
    else if (item.title.includes(q)) title.push(item);
    else if (item.text.includes(q)) context.push(item);
  }
  return {
    items: exact.concat(prefix, title, context),
    notes: index.notes.filter(entry => (includeHidden || !entry.hidden) && entry.text.includes(q)),
  };
}
