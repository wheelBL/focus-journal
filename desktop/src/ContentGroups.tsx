import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight20Regular, Add20Regular, Search20Regular } from '@fluentui/react-icons';
import { ItemSymbol, symbols } from './TaskSymbols';
import { contentGroups } from '../core/content-workspace';
import { outlineIndex, outlinePath } from '../core/outline';
import { Modal, useWorkspaceJournal } from './ui';
import { readContentScope, useContentScope } from './content-navigation';
import { useContentMemory, useContentMounted } from './content-page-state';
import './content-navigation.css';

export function ContentGroups({ visibleIds }: { visibleIds?: ReadonlySet<string> }) {
  const { data } = useWorkspaceJournal();
  return <GroupNavigation key={data.dataPath} visibleIds={visibleIds} />;
}

function GroupNavigation({ visibleIds }: { visibleIds?: ReadonlySet<string> }) {
  const { data } = useWorkspaceJournal(),
    { scopeId, setScopeId } = useContentScope(data.dataPath);
  const [sectionCollapsed, setSectionCollapsed] = useContentMemory(
    `journal.group-section-collapse.${data.dataPath}`,
    false,
  );
  const [collapsedIds, setCollapsedIds] = useContentMemory<string[]>(
    `journal.group-collapse.${data.dataPath}`,
    [],
  );
  const [addingFor, setAddingFor] = useState<{ id: string | null } | null>(null);
  const [finding, setFinding] = useState(false);
  const listId = useId(),
    newGroupInput = useRef<HTMLInputElement>(null),
    focusNewGroup = useRef(false),
    addButton = useRef<HTMLButtonElement>(null);
  const groupList = useRef<HTMLDivElement>(null),
    activeGroup = useRef<HTMLButtonElement>(null),
    findButton = useRef<HTMLButtonElement>(null);
  const adding = addingFor?.id === scopeId;
  const collapsed = useMemo(() => new Set(collapsedIds), [collapsedIds]);
  const index = useMemo(() => outlineIndex(data.state), [data.state]);
  const groups = useMemo(() => contentGroups(data.state), [data.state]);
  const scopePath = useMemo(() => (scopeId ? outlinePath(index, scopeId) : []), [index, scopeId]);
  const scopeLabel = scopePath.map(node => node.title).join(' / ');

  useEffect(() => {
    if (!scopeId) return;
    const ancestors = new Set(scopePath.slice(0, -1).map(node => node.id));
    if (collapsedIds.some(id => ancestors.has(id)))
      setCollapsedIds(current => current.filter(id => !ancestors.has(id)));
  }, [scopeId]);

  useLayoutEffect(() => {
    if (adding && !sectionCollapsed && focusNewGroup.current) {
      focusNewGroup.current = false;
      newGroupInput.current?.focus();
    }
  }, [adding, sectionCollapsed]);

  const entries = useMemo(() => {
    const scopeIds = new Set(scopePath.map(node => node.id));
    const visibleGroups = visibleIds
      ? groups.filter(group => visibleIds.has(group.id) || scopeIds.has(group.id))
      : groups;
    const groupIds = new Set(visibleGroups.map(group => group.id));
    const rows = visibleGroups.map(group => {
      const path = outlinePath(index, group.id);
      const parentPath = path.slice(0, -1);
      return {
        group,
        parentPath: parentPath.map(node => node.title).join(' / '),
        parents: parentPath.filter(node => groupIds.has(node.id)),
      };
    });
    const parentsWithChildren = new Set(rows.map(row => row.parents.at(-1)?.id));
    return rows.map(row => ({ ...row, hasChildren: parentsWithChildren.has(row.group.id) }));
  }, [groups, index, visibleIds, scopePath]);
  const visibleRows = useMemo(
    () => entries.filter(entry => !entry.parents.some(parent => collapsed.has(parent.id))),
    [entries, collapsed],
  );
  const activeVisible = visibleRows.some(row => row.group.id === scopeId);
  useLayoutEffect(() => {
    const list = groupList.current,
      active = activeGroup.current;
    if (sectionCollapsed || !list || !active) return;
    // In short windows the context scrolls as one list. Re-evaluate the
    // scroll owner when the window changes height, without watching scroll.
    const reveal = () => {
      const pane =
        window.getComputedStyle(list).overflowY === 'auto'
          ? list
          : list.closest<HTMLElement>('.sidebar-content');
      if (!pane || !pane.clientHeight) return;
      const frame = pane.getBoundingClientRect(),
        row = active.getBoundingClientRect();
      if (row.top < frame.top) pane.scrollTop += row.top - frame.top;
      else if (row.bottom > frame.bottom) pane.scrollTop += row.bottom - frame.bottom;
    };
    reveal();
    window.addEventListener('resize', reveal);
    return () => window.removeEventListener('resize', reveal);
  }, [scopeId, sectionCollapsed, activeVisible]);

  const closeFinder = () => {
    setFinding(false);
    window.requestAnimationFrame(() => findButton.current?.focus({ preventScroll: true }));
  };
  const openCreation = () => {
    if (adding && !sectionCollapsed) {
      newGroupInput.current?.focus();
      return;
    }
    focusNewGroup.current = true;
    setSectionCollapsed(false);
    setAddingFor({ id: scopeId });
  };
  const closeCreation = () => {
    setAddingFor(null);
    if (!sectionCollapsed) addButton.current?.focus();
  };

  return (
    <section className="shared-content-groups">
      <div className="group-section-heading">
        <h2 className="context-heading">
          <button
            type="button"
            className="group-section-toggle"
            aria-label={sectionCollapsed ? '展开分组列表' : '折叠分组列表'}
            aria-expanded={!sectionCollapsed}
            aria-controls={listId}
            onClick={() => setSectionCollapsed(!sectionCollapsed)}
          >
            <ChevronRight20Regular aria-hidden="true" />
            <span>分组</span>
          </button>
        </h2>
        {entries.length > 5 && (
          <button
            type="button"
            ref={findButton}
            className="group-section-add"
            aria-label="查找分组"
            aria-haspopup="dialog"
            title="查找分组"
            onClick={() => setFinding(true)}
          >
            <Search20Regular />
          </button>
        )}
        <button
          type="button"
          ref={addButton}
          className="group-section-add"
          aria-label="新增分组"
          title="在当前范围中新增分组"
          onClick={openCreation}
        >
          <Add20Regular />
        </button>
      </div>
      {sectionCollapsed && scopeId && (
        <div className="group-scope-summary">
          <span title={scopeLabel}>{scopeLabel || '当前分组不可用'}</span>
          <button type="button" onClick={() => setScopeId(null)}>
            全部分组
          </button>
        </div>
      )}
      <div id={listId} className="shared-group-body" hidden={sectionCollapsed}>
        {adding && (
          <GroupCreate
            key={scopeId ?? ''}
            scopeId={scopeId}
            inputRef={newGroupInput}
            onClose={closeCreation}
            onSaved={id => {
              closeCreation();
              if (readContentScope(data.dataPath) === scopeId) setScopeId(id);
            }}
          />
        )}
        <nav aria-label="共享分组" className="context-nav">
          <button
            className={!scopeId ? 'selected' : ''}
            aria-pressed={!scopeId}
            onClick={() => setScopeId(null)}
          >
            <symbols.group data-symbol="group" aria-hidden="true" />
            <span>全部分组</span>
          </button>
          <div className="shared-group-list" ref={groupList}>
            {visibleRows.map(({ group, parentPath, parents, hasChildren }) => (
              <div
                key={group.id}
                data-content-group={group.id}
                className="shared-group-row"
                style={{ paddingInlineStart: Math.min(parents.length, 4) * 12 }}
              >
                {hasChildren ? (
                  <button
                    type="button"
                    className="group-chevron"
                    aria-label={`${collapsed.has(group.id) ? '展开' : '折叠'}分组 ${group.title}`}
                    aria-expanded={!collapsed.has(group.id)}
                    onClick={() =>
                      setCollapsedIds(ids =>
                        ids.includes(group.id)
                          ? ids.filter(id => id !== group.id)
                          : [...ids, group.id],
                      )
                    }
                  >
                    <ChevronRight20Regular aria-hidden="true" />
                  </button>
                ) : (
                  <span className="group-chevron" />
                )}
                <button
                  ref={scopeId === group.id ? activeGroup : undefined}
                  className={scopeId === group.id ? 'selected' : ''}
                  aria-pressed={scopeId === group.id}
                  title={parentPath ? `${parentPath} / ${group.title}` : group.title}
                  onClick={() => setScopeId(group.id)}
                >
                  <ItemSymbol task={group} />
                  <span>{group.title}</span>
                </button>
              </div>
            ))}
          </div>
        </nav>
      </div>
      {finding && (
        <GroupFinder
          entries={entries}
          scopeId={scopeId}
          onClose={closeFinder}
          onSelect={id => {
            closeFinder();
            setScopeId(id);
          }}
        />
      )}
    </section>
  );
}

function GroupFinder({
  entries,
  scopeId,
  onClose,
  onSelect,
}: {
  entries: ReadonlyArray<{ group: { id: string; title: string }; parentPath: string }>;
  scopeId: string | null;
  onClose: () => void;
  onSelect: (id: string | null) => void;
}) {
  const [query, setQuery] = useState('');
  const firstMatch = useRef<HTMLButtonElement>(null);
  const terms = query
    .toLocaleLowerCase()
    .split(/\s+|\//u)
    .filter(Boolean);
  const matches = entries.filter(({ group, parentPath }) => {
    const text = `${parentPath} / ${group.title}`.toLocaleLowerCase();
    return terms.every(term => text.includes(term));
  });
  return (
    <Modal title="查找分组" onClose={onClose}>
      <div className="group-finder">
        <input
          type="search"
          aria-label="搜索分组"
          placeholder="输入分组名称或上级名称"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            if (e.key === 'ArrowDown' && firstMatch.current) {
              e.preventDefault();
              firstMatch.current.focus();
            }
            if (e.key === 'Enter' && terms.length && matches.length === 1) {
              e.preventDefault();
              onSelect(matches[0].group.id);
            }
          }}
        />
        <div className="group-finder-results" aria-label="分组搜索结果">
          {!terms.length && (
            <button type="button" aria-pressed={!scopeId} onClick={() => onSelect(null)}>
              全部分组
            </button>
          )}
          {matches.map(({ group, parentPath }, index) => (
            <button
              type="button"
              ref={index === 0 ? firstMatch : undefined}
              key={group.id}
              aria-pressed={group.id === scopeId}
              onClick={() => onSelect(group.id)}
            >
              <strong>{group.title}</strong>
              {parentPath && <small>{parentPath}</small>}
            </button>
          ))}
          {!matches.length && <p role="status">没有匹配的分组</p>}
        </div>
      </div>
    </Modal>
  );
}

function GroupCreate({
  scopeId,
  inputRef,
  onClose,
  onSaved,
}: {
  scopeId: string | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const { data, run, busy } = useWorkspaceJournal();
  const [title, setTitle] = useContentMemory(
    `journal.new-group.${data.dataPath}.${JSON.stringify(scopeId)}`,
    '',
  );
  const [error, setError] = useState(''),
    [saving, setSaving] = useState(false),
    pending = useRef(false),
    mounted = useContentMounted();
  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending.current || busy || !title.trim()) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await run({
        type: 'outline.create',
        payload: { title: title.trim(), kind: 'group', parentId: scopeId },
      });
      setTitle(current => (current === title ? '' : current));
      const id = result.commandResult?.createdItemIds[0];
      if (mounted.current) {
        if (id) onSaved(id);
        else onClose();
      }
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  return (
    <form
      aria-label="新增分组"
      aria-busy={saving}
      onSubmit={e => void create(e)}
      className="shared-group-create"
    >
      <input
        aria-label="新分组名称"
        ref={inputRef}
        value={title}
        maxLength={120}
        readOnly={saving}
        onChange={e => setTitle(e.target.value)}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
            if (e.key === 'Enter') e.preventDefault();
            return;
          }
          if (e.key === 'Escape' && !pending.current) onClose();
        }}
      />
      <div>
        <button disabled={saving || busy || !title.trim()} type="submit">
          {saving ? '正在保存…' : '保存'}
        </button>
        <button type="button" disabled={saving} onClick={onClose}>
          取消
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
