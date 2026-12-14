import React, { useId, useMemo, useRef, useState } from 'react';
import type { JournalState } from '../core/types';
import { groupChoices } from './content-page-state';

export function ContentParentPicker({
  state,
  value,
  onChange,
  excludeInbox = false,
}: {
  state: JournalState;
  value: string | null;
  onChange: (id: string | null) => void;
  excludeInbox?: boolean;
}) {
  const id = useId(),
    select = useRef<HTMLSelectElement>(null),
    searchButton = useRef<HTMLButtonElement>(null),
    [searching, setSearching] = useState(false),
    [query, setQuery] = useState('');
  const choices = useMemo(() => groupChoices(state, excludeInbox), [state, excludeInbox]);
  const canSearch = choices.length > 8,
    showSearch = canSearch && searching,
    needle = showSearch ? query.trim().toLocaleLowerCase() : '';
  const matches = needle
    ? choices.filter(c => c.path.toLocaleLowerCase().includes(needle))
    : choices;
  const selected = choices.find(c => c.id === value);
  const searchKeys = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setSearching(false);
      setQuery('');
      searchButton.current?.focus();
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (needle && matches.length === 1) {
        onChange(matches[0].id);
        setSearching(false);
        setQuery('');
      }
      select.current?.focus();
    }
  };
  if (!choices.length && !value) return null;
  return (
    <div className="content-parent-picker">
      <div className="content-parent-heading">
        <label htmlFor={id}>归属分组</label>
        {canSearch && (
          <button
            ref={searchButton}
            type="button"
            aria-expanded={showSearch}
            aria-controls={showSearch ? id + '-search' : undefined}
            onClick={() => {
              setSearching(!showSearch);
              setQuery('');
            }}
          >
            {showSearch ? '收起搜索' : '搜索分组'}
          </button>
        )}
      </div>
      {showSearch && (
        <input
          autoFocus
          id={id + '-search'}
          type="search"
          aria-label="搜索完整分组路径"
          placeholder="输入分组名或路径"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={searchKeys}
        />
      )}
      <select
        ref={select}
        id={id}
        aria-label="归属分组"
        value={value ?? '__root__'}
        onChange={e => onChange(e.target.value === '__root__' ? null : e.target.value)}
      >
        <option value="__root__">最外层</option>
        {value && !selected && (
          <option disabled value={value}>
            原分组不可用，请重新选择
          </option>
        )}
        {selected && !matches.includes(selected) && (
          <option value={selected.id}>{selected.path}</option>
        )}
        {matches.map(c => (
          <option key={c.id} value={c.id}>
            {c.path}
          </option>
        ))}
      </select>
      {needle && !matches.length && (
        <small role="status">没有找到这个分组。可以修改搜索或选择最外层。</small>
      )}
    </div>
  );
}
