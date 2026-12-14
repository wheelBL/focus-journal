import { isGroup, isTask } from '../core/item-kind';
import type { ItemPresentation } from '../core/item-presentation';
import type { Task } from '../core/types';
import type { OutlineIndex, OutlineNode } from '../core/outline';
/** Indent follows visible ancestors. The visual gutter is capped, the hierarchy is not. */
export function rowIndent(depth: number) {
  return { paddingLeft: 8 + Math.min(depth, 7) * 18 };
}
export interface OutlineRow {
  node: OutlineNode;
  depth: number;
  position: number;
  size: number;
}

/** Only a closed branch needs a substitute for deadlines the user can't see.
 * Count matches, never context rows or tasks excluded by a filter. */
export function foldedDeadlines(
  index: OutlineIndex,
  matches: ReadonlySet<string>,
  states: ReadonlyMap<string, ItemPresentation>,
) {
  const totals = new Map<string, number>();
  for (let i = index.ordered.length - 1; i >= 0; i--) {
    const { id, parentId } = index.ordered[i];
    if (!parentId) continue;
    const count = (totals.get(id) ?? 0) + (matches.has(id) && states.get(id)?.ownOverdue ? 1 : 0);
    if (count) totals.set(parentId, (totals.get(parentId) ?? 0) + count);
  }
  return totals;
}

/** Keep each requested row and the path connecting it to its root. */
export function outlinePaths(index: OutlineIndex, ids: Iterable<string>): Set<string> {
  const visible = new Set<string>();
  for (const id of ids) {
    let node = index.nodes.get(id);
    while (node && !visible.has(node.id)) {
      visible.add(node.id);
      node = node.parentId ? index.nodes.get(node.parentId) : undefined;
    }
  }
  return visible;
}

/** Transparent legacy information ancestors preserve task reachability without becoming task rows. */
export function projectedChildren(
  index: OutlineIndex,
  id: string | null,
  keep: Set<string>,
  taskOnly = false,
): OutlineNode[] {
  const result: OutlineNode[] = [],
    stack = [...(index.children.get(id) ?? [])].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    if (!keep.has(node.id)) continue;
    if (!taskOnly || isTask(node.record as Task) || isGroup(node.record as Task)) result.push(node);
    else {
      const nested = index.children.get(node.id) ?? [];
      for (let i = nested.length - 1; i >= 0; i--) stack.push(nested[i]);
    }
  }
  return result;
}
/** A logical, filtered projection; it never rewrites the canonical hierarchy. */
export function projectOutline(
  index: OutlineIndex,
  keep: Set<string>,
  matches: Set<string>,
  pinned: string | null,
  scope: string | null,
  collapsed: Set<string>,
  layout: 'tree' | 'flat',
  sorted: (nodes: OutlineNode[]) => OutlineNode[],
  taskOnly = false,
): OutlineRow[] {
  if (layout === 'flat') {
    const nodes = sorted(index.ordered).filter(
      n => (matches.has(n.id) || n.id === pinned) && (!taskOnly || isTask(n.record as Task)),
    );
    return nodes.map((node, i) => ({ node, depth: 0, position: i + 1, size: nodes.length }));
  }
  const children = (id: string | null) => sorted(projectedChildren(index, id, keep, taskOnly));
  const scopeNode = scope ? index.nodes.get(scope) : undefined;
  const roots =
      scopeNode && keep.has(scopeNode.id)
        ? !taskOnly || isTask(scopeNode.record as Task) || isGroup(scopeNode.record as Task)
          ? [scopeNode]
          : children(scopeNode.id)
        : scope
          ? []
          : children(null),
    rows: OutlineRow[] = [],
    stack = roots
      .map((node, i) => ({ node, depth: 0, position: i + 1, size: roots.length }))
      .reverse();
  while (stack.length) {
    const row = stack.pop()!;
    rows.push(row);
    if (!collapsed.has(row.node.id)) {
      const nested = children(row.node.id);
      for (let i = nested.length - 1; i >= 0; i--)
        stack.push({ node: nested[i], depth: row.depth + 1, position: i + 1, size: nested.length });
    }
  }
  return rows;
}
