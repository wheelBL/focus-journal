import {useEffect, useId, useMemo, useRef, type FormEvent, type KeyboardEvent} from 'react';
import {Checkmark16Regular, Dismiss16Regular} from '@fluentui/react-icons';
import {changeNowDoing, emptyNowDoing, nowDoingTextLimit, parseNowDoing, type NowDoingBridge, type NowDoingChange} from '../core/now-doing';
import {useHandSession} from './hand-session';
import {api} from './api';
import {Button} from './ui';

function browserStore(dataPath: string): NowDoingBridge {
  const key = `journal.now-doing.${dataPath}`;
  const read = () => {
    const saved = window.localStorage.getItem(key);
    return saved === null ? emptyNowDoing() : parseNowDoing(saved);
  };
  return {
    read: async () => read(),
    change: async action => {
      const next = changeNowDoing(read(), action, () => window.crypto.randomUUID());
      window.localStorage.setItem(key, JSON.stringify(next));
      return next;
    },
  };
}

export function NowDoing({dataPath}: {dataPath: string}) {
  const store = useMemo(() => api.nowDoing ?? browserStore(dataPath), [dataPath]);
  const session = useHandSession(dataPath);
  const {list,readFailed,editing,saving,error} = session;
  const editFocus = useRef(false);
  const headingId = useId();
  useEffect(() => {void session.read(store);}, [session,store]);
  const update = (action: NowDoingChange) => session.change(store, action);
  const entries = list?.entries ?? [];
  const first = entries.find(entry => entry.id === list?.firstId);
  const ordered = first ? [first, ...entries.filter(entry => entry !== first)] : entries;
  const removed = session.removed.at(-1);
  const closeEdit = () => {if(editing)session.edits.delete(editing); session.editing = null; editFocus.current = false; session.touch();};

  return <section className="now-doing" aria-labelledby={headingId}>
    <div className="today-section-heading">
      <h2 id={headingId}>手头清单</h2>
      <span className="muted">手动记录 · 仅本机</span>
    </div>
    {list ? <>
      <EntryForm value={session.draft} onDraft={text => {session.draft = text;session.touch();}} busy={saving} label="现在正在做什么" onSave={text => update({type: 'add', text})}/>
      {ordered.length > 0 && <ul className="now-doing-list">
        {ordered.map(entry => <li key={entry.id} className={entry.id === list.firstId ? 'now-doing-first' : undefined}>
          {editing === entry.id ? <EntryForm
            value={session.edits.get(entry.id) ?? entry.text} autoFocus={editFocus.current}
            onDraft={text => {session.edits.set(entry.id, text);session.touch();}}
            busy={saving}
            label="修改正在做的记录"
            onCancel={closeEdit}
            onSave={text => update({type: 'edit', id: entry.id, text})}/>
            : <>
              <Button subtle type="button" className="now-doing-title" disabled={saving} title={session.edits.has(entry.id)?'继续编辑草稿':'修改记录'} onClick={() => {session.editing = entry.id; editFocus.current = true; session.touch();}}>{entry.text}{session.edits.has(entry.id)&&<small className="muted"> · 草稿</small>}</Button>
              <Button subtle type="button" aria-label={`先做 ${entry.text}`} aria-pressed={entry.id === list.firstId} disabled={saving}
                onClick={() => void update({type: 'choose', id: entry.id})}>{entry.id === list.firstId && <Checkmark16Regular aria-hidden="true"/>}先做</Button>
              <Button subtle type="button" aria-label={`移出 ${entry.text}`} title="移出清单" disabled={saving}
                onClick={() => void update({type: 'remove', id: entry.id})}><Dismiss16Regular/></Button>
            </>}
        </li>)}
      </ul>}
      {removed && <div className="hand-undo"><span role="status" title={removed.entry.text}>已移出「{removed.entry.text}」</span><Button subtle disabled={saving} onClick={() => void update({type:'restore', removal:removed})}>撤销移出</Button></div>}
      {error && <p className="now-doing-error" role="alert">{api.nowDoing ? error : '清单未保存，请重试。'}</p>}
    </> : readFailed ? <div className="now-doing-load">
      <span role="alert">暂时无法读取清单。</span>
      <Button subtle onClick={() => void session.read(store)}>重试读取</Button>
    </div> : <p className="now-doing-load muted" role="status">正在读取清单…</p>}
  </section>;
}

function EntryForm({value: text, busy, label, onSave, onCancel, onDraft, autoFocus = false}: {
  value: string;
  onDraft: (text: string) => void;
  autoFocus?: boolean;
  busy: boolean;
  label: string;
  onSave: (text: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const composing = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || composing.current || !text.trim()) return;
    void onSave(text);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.stopPropagation();
      if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat) event.preventDefault();
    }
    if (event.key === 'Escape' && onCancel && !busy && !composing.current && !event.nativeEvent.isComposing) {
      event.stopPropagation();
      onCancel();
    }
  }

  return <form className="now-doing-form" onSubmit={submit}>
    <input aria-label={label} placeholder="记下手头正在做的事…" value={text} maxLength={nowDoingTextLimit} autoComplete="off"
      autoFocus={autoFocus} readOnly={busy} onChange={event => onDraft(event.target.value)} onKeyDown={handleKey}
      onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}/>
    <Button type="submit" disabled={busy || !text.trim()}>{onCancel ? '保存' : '添加'}</Button>
    {onCancel && <Button subtle type="button" disabled={busy} onClick={onCancel}>取消</Button>}
  </form>;
}
