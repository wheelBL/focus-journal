import {useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent} from 'react';
import {Checkmark16Regular, Dismiss16Regular} from '@fluentui/react-icons';
import {changeNowDoing, emptyNowDoing, nowDoingTextLimit, parseNowDoing, type NowDoingBridge, type NowDoingChange, type NowDoingList} from '../core/now-doing';
import {api} from './api';
import {Button} from './ui';
import {useDialogAction} from './useDialogAction';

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
  const [list, setList] = useState<NowDoingList | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const headingId = useId();
  const {perform, saving, error} = useDialogAction();

  useEffect(() => {
    let current = true;
    void store.read().then(value => {
      if (current) setList(value);
    }).catch(() => {
      if (current) setReadFailed(true);
    });
    return () => { current = false; };
  }, [store, attempt]);

  const update = (action: NowDoingChange) => perform(async () => {
    setList(await store.change(action));
  });
  const entries = list?.entries ?? [];
  const first = entries.find(entry => entry.id === list?.firstId);
  const ordered = first ? [first, ...entries.filter(entry => entry !== first)] : entries;

  return <section className="now-doing" aria-labelledby={headingId}>
    <div className="today-section-heading">
      <h2 id={headingId}>手头清单</h2>
      <span className="muted">手动记录 · 仅本机</span>
    </div>
    {list ? <>
      <EntryForm busy={saving} label="现在正在做什么" onSave={text => update({type: 'add', text})}/>
      {ordered.length > 0 && <ul className="now-doing-list">
        {ordered.map(entry => <li key={entry.id} className={entry.id === list.firstId ? 'now-doing-first' : undefined}>
          {editing === entry.id ? <EntryForm
            initial={entry.text}
            busy={saving}
            label="修改正在做的记录"
            onCancel={() => setEditing(null)}
            onSave={async text => {
              const saved = await update({type: 'edit', id: entry.id, text});
              if (saved) setEditing(null);
              return saved;
            }}/>
            : <>
              <Button subtle type="button" className="now-doing-title" disabled={saving} title="修改记录" onClick={() => setEditing(entry.id)}>{entry.text}</Button>
              <Button subtle type="button" aria-label={`先做 ${entry.text}`} aria-pressed={entry.id === list.firstId} disabled={saving}
                onClick={() => void update({type: 'choose', id: entry.id})}>{entry.id === list.firstId && <Checkmark16Regular aria-hidden="true"/>}先做</Button>
              <Button subtle type="button" aria-label={`移出 ${entry.text}`} title="移出清单" disabled={saving}
                onClick={() => void update({type: 'remove', id: entry.id})}><Dismiss16Regular/></Button>
            </>}
        </li>)}
      </ul>}
      {error && <p className="now-doing-error" role="alert">{api.nowDoing ? error : '清单未保存，请重试。'}</p>}
    </> : readFailed ? <div className="now-doing-load">
      <span role="alert">暂时无法读取清单。</span>
      <Button subtle onClick={() => { setReadFailed(false); retry(value => value + 1); }}>重试读取</Button>
    </div> : <p className="now-doing-load muted" role="status">正在读取清单…</p>}
  </section>;
}

function EntryForm({initial = '', busy, label, onSave, onCancel}: {
  initial?: string;
  busy: boolean;
  label: string;
  onSave: (text: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [text, setText] = useState(initial);
  const composing = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || composing.current || !text.trim()) return;
    void onSave(text).then(saved => {
      if (saved && !onCancel) setText('');
    });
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
      autoFocus={!!onCancel} readOnly={busy} onChange={event => setText(event.target.value)} onKeyDown={handleKey}
      onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}/>
    <Button type="submit" disabled={busy || !text.trim()}>{onCancel ? '保存' : '添加'}</Button>
    {onCancel && <Button subtle type="button" disabled={busy} onClick={onCancel}>取消</Button>}
  </form>;
}
