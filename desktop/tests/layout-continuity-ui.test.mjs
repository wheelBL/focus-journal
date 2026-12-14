import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';
import { emptyFilter } from '../core/filters.ts';

const row = id => document.querySelector(`[data-outline-id="${id}"]`);

test('layout switching preserves collapsed branches, selection and independent scroll positions, including virtual lists', async () => {
  const h = await appDom();
  try {
    const parent = h.add('分支', null),
      child = h.add('子项', parent),
      other = h.add('选中项', null);
    for (let i = 0; i < 405; i++) h.add(`填充${i}`, null);
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(h.label('折叠分支'));
    await h.click(row(other));
    const pane = h.label('事项树');
    await h.action(() => {
      pane.scrollTop = 3200;
      pane.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    const visibleIds = () =>
      [...pane.querySelectorAll('[data-outline-id]')].map(el => el.dataset.outlineId);
    const treeViewport = visibleIds();
    assert.ok(treeViewport.length < 100);
    assert.ok(!treeViewport.includes(other));
    await h.click(h.label('树形视图'));
    assert.equal(pane.scrollTop, 3200);
    assert.deepEqual(visibleIds(), treeViewport);
    await h.click(h.label('平铺视图'));
    assert.equal(document.querySelector('[aria-label="全部展开"]'), null);
    assert.equal(pane.scrollTop, 3200);
    await h.action(() => {
      pane.scrollTop = 6400;
      pane.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    const flatViewport = visibleIds();
    assert.ok(flatViewport.length < 100);
    assert.notDeepEqual(flatViewport, treeViewport);
    await h.click(h.label('树形视图'));
    assert.equal(pane.scrollTop, 3200);
    assert.deepEqual(visibleIds(), treeViewport);
    await h.click(h.label('平铺视图'));
    assert.equal(pane.scrollTop, 6400);
    assert.deepEqual(visibleIds(), flatViewport);
    await h.click(h.label('树形视图'));
    assert.equal(pane.scrollTop, 3200);
    const saved = JSON.parse(
      window.localStorage.getItem(`journal.tree.${h.service.snapshot().dataPath}`),
    );
    assert.equal(saved.selected, other);
    assert.ok(saved.collapsed.includes(parent));
    assert.deepEqual(saved.layoutPositions, { tree: 3200, flat: 6400 });
    await h.click(h.label('今日'));
    await h.click(h.label('任务'));
    assert.equal(h.label('事项树').scrollTop, 3200);
    await h.click(h.label('平铺视图'));
    assert.equal(h.label('事项树').scrollTop, 6400);
  } finally {
    await h.close();
  }
});

test('bulk expansion affects only the filtered tree and never reveals hidden completed items', async () => {
  const h = await appDom();
  try {
    const parent = h.add('范围内', null),
      child = h.add('范围内子项', parent),
      done = h.add('已完成隐藏', parent),
      outside = h.add('范围外', null);
    h.add('范围外子项', outside);
    h.service.execute({ type: 'task.status', payload: { id: done, status: 'done' } });
    const filter = { ...emptyFilter(), scopeId: parent };
    window.localStorage.setItem(
      `journal.content-scope.${h.service.snapshot().dataPath}`,
      JSON.stringify(parent),
    );
    window.localStorage.setItem(
      `journal.tree.${h.service.snapshot().dataPath}`,
      JSON.stringify({
        selected: child,
        filter,
        activeView: '',
        collapsed: [parent, outside],
        showDetails: true,
        scrollTop: 0,
        layout: 'tree',
        completedDefaultVersion: 1,
      }),
    );
    await h.mount();
    await h.click(h.label('任务'));
    assert.ok(!row(child));
    await h.click(h.label('全部展开'));
    assert.ok(row(child));
    assert.ok(!row(done));
    assert.ok(!row(outside));
    let saved = JSON.parse(
      window.localStorage.getItem(`journal.tree.${h.service.snapshot().dataPath}`),
    );
    assert.ok(saved.collapsed.includes(outside));
    assert.ok(!saved.collapsed.includes(parent));
    assert.equal(saved.selected, child);
    await h.click(h.label('全部折叠'));
    assert.ok(!row(child));
    saved = JSON.parse(
      window.localStorage.getItem(`journal.tree.${h.service.snapshot().dataPath}`),
    );
    assert.ok(saved.collapsed.includes(outside));
    assert.ok(saved.collapsed.includes(parent));
    await h.click(h.label('视图选项'));
    const panel = h.query('.filter-controls .action-popover-panel');
    assert.equal(panel.querySelector('[aria-label="全部展开"]'), null);
    assert.equal(panel.querySelector('[aria-label="全部折叠"]'), null);
  } finally {
    await h.close();
  }
});

test('virtual scrolling preserves an active inline edit and creation draft with one keyboard tab stop', async () => {
  const h = await appDom();
  try {
    const ids = Array.from({ length: 100 }, (_, i) =>
      h.add('滚动测试 ' + String(i).padStart(3, '0'), null),
    );
    await h.mount();
    await h.click(h.label('任务'));
    await h.input(h.label('视图排序'), 'manual');
    const pane = h.label('事项树'),
      scroll = top =>
        h.action(() => {
          pane.scrollTop = top;
          pane.dispatchEvent(new Event('scroll', { bubbles: true }));
        });
    await h.click(row(ids[0]));
    await h.key(row(ids[0]), 'F2');
    const editor = h.query('.inline-editor input');
    await h.input(editor, '不丢掉的文字');
    editor.setSelectionRange(1, 4);
    await scroll(2350);
    assert.equal(h.query('.inline-editor input'), editor);
    assert.equal(editor.value, '不丢掉的文字');
    assert.equal(document.activeElement, editor);
    assert.deepEqual([editor.selectionStart, editor.selectionEnd], [1, 4]);
    assert.ok(pane.querySelectorAll('[data-outline-id]').length < 50);
    assert.equal(row(ids[3]), null);
    await scroll(0);
    assert.equal(h.query('.inline-editor input'), editor);
    await h.key(editor, 'Escape');
    assert.equal(h.get(ids[0]).title, '滚动测试 000');
    await h.click(row(ids[0]));
    await h.key(row(ids[0]), 'Insert');
    const capture = h.label('新事项名称');
    await h.input(capture, '继续起草');
    await scroll(2350);
    assert.equal(h.label('新事项名称'), capture);
    assert.equal(capture.value, '继续起草');
    assert.equal(document.activeElement, capture);
    await scroll(0);
    assert.equal(h.label('新事项名称'), capture);
    await h.key(capture, 'Escape');
    await scroll(2350);
    assert.equal(row(ids[0]), null);
    assert.equal(pane.querySelectorAll('[role=treeitem][tabindex="0"]').length, 1);
  } finally {
    await h.close();
  }
});

test('a restored inline draft stays on its own row when the current selection is elsewhere', async () => {
  const h = await appDom();
  try {
    const ids = Array.from({ length: 105 }, (_, i) =>
      h.add('恢复草稿 ' + String(i).padStart(3, '0'), null),
    );
    const data = h.service.snapshot(),
      editId = ids[2],
      selected = ids[5],
      title = h.get(editId).title;
    window.localStorage.setItem(
      'journal.inline-drafts.' + data.dataPath,
      JSON.stringify([
        [
          JSON.stringify([editId, 'title']),
          { surface: 'tree', base: title, text: '上次未提交的文字' },
        ],
      ]),
    );
    window.localStorage.setItem(
      'journal.tree.' + data.dataPath,
      JSON.stringify({
        selected,
        filter: { ...emptyFilter(), sort: 'manual' },
        activeView: '',
        collapsed: [],
        layout: 'tree',
        completedDefaultVersion: 1,
      }),
    );
    await h.mount();
    await h.click(h.label('任务'));
    const pane = h.label('事项树'),
      editor = h.query('.inline-editor input', row(editId));
    assert.equal(row(selected).getAttribute('aria-selected'), 'true');
    await h.action(() => editor.focus());
    await h.input(editor, '继续编写未提交的内容');
    editor.setSelectionRange(2, 6);
    const scroll = top =>
      h.action(() => {
        pane.scrollTop = top;
        pane.dispatchEvent(new Event('scroll', { bubbles: true }));
      });
    await scroll(2550);
    assert.equal(pane.querySelector('.inline-editor input'), editor);
    assert.equal(document.activeElement, editor);
    assert.deepEqual([editor.selectionStart, editor.selectionEnd], [2, 6]);
    assert.equal(editor.value, '继续编写未提交的内容');
    await scroll(0);
    assert.equal(pane.querySelector('.inline-editor input'), editor);
    await h.key(editor, 'Escape');
    assert.equal(pane.querySelector('.inline-editor input'), null);
    assert.equal(h.get(editId).title, title);
  } finally {
    await h.close();
  }
});
