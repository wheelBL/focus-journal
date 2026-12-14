import React, { useId, type RefObject } from 'react';
import {
  ArrowEnterLeft20Regular,
  Checkmark16Regular,
  Dismiss16Regular,
} from '@fluentui/react-icons';
import { symbols } from './TaskSymbols';
import type { Snapshot } from '../core/types';
import { itemTypeLabels } from '../core/item-kind';
import { CapturePreview, type useCaptureDraft } from './SemanticCapture';
import { primaryModifier, shortcutLabel } from './platform';
import { Button } from './ui';
import type { OutlineCreator } from './outline-creation-draft';
import { rowIndent } from './outline-projection';

type Props = {
  data: Snapshot;
  creator: OutlineCreator;
  capture: ReturnType<typeof useCaptureDraft>;
  form: RefObject<HTMLFormElement | null>;
  input: RefObject<HTMLInputElement | null>;
  depth: number;
  path: string;
  showPath: boolean;
  value: string;
  error: string;
  saving: boolean;
  busy: boolean;
  onChange: (value: string) => void;
  onNest: (outdent: boolean) => void;
  onCancel: () => void;
  onSave: (event: React.FormEvent | React.KeyboardEvent, finish?: boolean) => void;
};

/** A draft occupies the same leading slots as a saved row, including on narrow panes. */
export function OutlineComposer({
  data,
  creator,
  capture,
  form,
  input,
  depth,
  path,
  showPath,
  value,
  error,
  saving,
  busy,
  onChange,
  onNest,
  onCancel,
  onSave,
}: Props) {
  const description = useId(),
    kind = capture.draft.itemType;
  const hasText = !!value.trim(),
    disabled = !capture.draft.title.trim() || saving || busy;
  const finish = shortcutLabel('Ctrl+Enter');
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    const { isComposing, keyCode } = event.nativeEvent;
    if (isComposing || keyCode === 229) {
      if (event.key === 'Enter') event.preventDefault();
      return;
    }
    if (saving) {
      if (['Enter', 'Escape', 'Tab'].includes(event.key)) event.preventDefault();
      return;
    }
    if (event.key === 'Tab' && !event.altKey && !primaryModifier(event)) {
      event.preventDefault();
      onNest(event.shiftKey);
    } else if (event.key === 'Enter' && primaryModifier(event)) onSave(event, true);
    else if (event.key === 'Escape') onCancel();
  };
  return (
    <form
      ref={form}
      className="inline-creator in-tree"
      data-draft-level={depth + 1}
      style={{ '--draft-indent': rowIndent(depth).paddingLeft + 'px' } as React.CSSProperties}
      data-parent-id={creator.parentId ?? ''}
      aria-busy={saving}
      aria-label={`新增${itemTypeLabels[kind]}`}
      onSubmit={e => onSave(e)}
    >
      <div className="tree-name draft-line" style={rowIndent(depth)}>
        {depth > 0 && (
          <span
            className="tree-guides"
            aria-hidden="true"
            style={{ width: Math.min(7, depth) * 18 }}
          />
        )}
        <span className="drag-grip invisible" aria-hidden="true" />
        <span className="tree-chevron invisible" aria-hidden="true" />
        <span className={`draft-marker marker-${kind}`} aria-hidden="true" title={path}>
          {kind === 'note' ? (
            <symbols.note />
          ) : kind === 'event' ? (
            <symbols.event />
          ) : kind === 'group' ? (
            <symbols.group />
          ) : kind === 'reminder' ? (
            <symbols.reminder />
          ) : null}
        </span>
        <input
          ref={input}
          className="draft-name"
          aria-label="新事项名称"
          aria-describedby={description}
          value={value}
          placeholder={kind === 'task' ? '新任务' : '新' + itemTypeLabels[kind]}
          maxLength={2000}
          autoComplete="off"
          onChange={event => onChange(event.target.value)}
          readOnly={saving}
          onKeyDown={onKeyDown}
        />
      </div>
      <span className="draft-actions">
        {hasText && (
          <>
            <Button type="submit" subtle disabled={disabled} title="保存并继续 · Enter">
              <ArrowEnterLeft20Regular aria-hidden="true" />
              <span>{saving ? '正在保存…' : '保存并继续'}</span>
            </Button>
            <Button
              type="button"
              subtle
              disabled={disabled}
              title={'保存并结束 · ' + finish}
              onClick={e => onSave(e, true)}
            >
              <Checkmark16Regular aria-hidden="true" />
              <span>保存并结束</span>
            </Button>
          </>
        )}
        <Button
          type="button"
          subtle
          className="draft-cancel"
          title={hasText ? '取消 · Esc' : '关闭 · Esc'}
          disabled={saving}
          onClick={onCancel}
        >
          <Dismiss16Regular aria-hidden="true" />
          <span className="draft-sr">{hasText ? '取消' : '关闭'}</span>
        </Button>
      </span>
      <span className="draft-sr" id={description} aria-live="polite">
        {path}，第 {depth + 1} 层。Tab 缩进，Shift+Tab 提升。Enter 保存并继续，{finish}{' '}
        保存并结束，Esc 取消。
      </span>
      {showPath && (
        <small className="draft-path" title={path}>
          {path}
        </small>
      )}
      {hasText && (
        <CapturePreview
          model={capture}
          data={data}
          parentId={creator.parentId}
          disabled={saving}
          outline
        />
      )}
      {error && <span role="alert">{error}</span>}
    </form>
  );
}
