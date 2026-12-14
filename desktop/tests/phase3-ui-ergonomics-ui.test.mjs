import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

test('Modal moves focus inside button-only dialogs and restores opener focus when closed', async () => {
  const h = await appDom();
  try {
    await h.mount();
    const shortcutsTrigger = h.label('快捷键');
    await h.action(() => shortcutsTrigger.focus());
    await h.click(shortcutsTrigger);

    const dialog = h.query('dialog[open]');
    assert.ok(dialog.contains(document.activeElement), 'focus should enter button-only dialog');
    await h.click(h.label('关闭', dialog));
    assert.equal(document.querySelector('dialog[open]'), null);
    assert.equal(document.activeElement, shortcutsTrigger);

    const manualTrigger = h.button('补记时间');
    await h.action(() => manualTrigger.focus());
    await h.click(manualTrigger);
    const manualDialog = h.query('dialog[open]');
    assert.ok(manualDialog.contains(document.activeElement));
    assert.ok(document.activeElement.matches('input,textarea,select'));
    await h.click(h.button('取消', manualDialog));
    assert.equal(document.querySelector('dialog[open]'), null);
    assert.equal(document.activeElement, manualTrigger);
  } finally {
    await h.close();
  }
});

test('SemanticCapture ignores Enter with IME keyCode 229 even when isComposing is false', async () => {
  const h = await appDom();
  try {
    await h.mount();
    const capture = h.label('快速添加事项名称');
    await h.input(capture, '输入法候选词');
    await h.key(capture, 'Enter', { isComposing: false, keyCode: 229 });
    assert.equal(
      h.service.snapshot().state.tasks.some(task => task.title === '输入法候选词'),
      false,
    );
    assert.equal(capture.value, '输入法候选词');

    await h.key(capture, 'Enter', { isComposing: false, keyCode: 13 });
    assert.equal(
      h.service.snapshot().state.tasks.some(task => task.title === '输入法候选词'),
      true,
    );
    assert.equal(capture.value, '');
  } finally {
    await h.close();
  }
});

test('OutlineMenu presents grouped sections, separators, destructive hints, and keeps keyboard navigation intact', async () => {
  const h = await appDom();
  try {
    const id = h.add('分组菜单校验');
    await h.mount();
    await h.click(h.label('任务'));
    const row = h.query(`[data-outline-id="${id}"]`);
    await h.context(row);

    const menu = h.query('[role="menu"]');
    const groupLabels = [...menu.querySelectorAll('.menu-group-label')].map(el =>
      el.textContent.trim(),
    );
    assert.deepEqual(groupLabels, ['新增其他', '安排与转换', '历史']);
    assert.ok(menu.querySelectorAll('hr[role="separator"]').length >= 3);
    assert.ok(h.button('取消事项', menu).classList.contains('menu-danger'));
    assert.ok(h.button('移入回收站', menu).classList.contains('menu-danger'));

    const enabled = [...menu.querySelectorAll('button:not(:disabled)')];
    assert.equal(document.activeElement, enabled[0]);
    const beforeIme = document.activeElement;
    await h.key(document.activeElement, 'ArrowDown', { isComposing: false, keyCode: 229 });
    assert.equal(document.activeElement, beforeIme);

    await h.key(document.activeElement, 'End');
    assert.equal(document.activeElement, enabled.at(-1));
    await h.key(document.activeElement, 'Home');
    assert.equal(document.activeElement, enabled[0]);
    await h.key(document.activeElement, 'Escape');
    assert.equal(document.querySelector('[role="menu"]'), null);
    assert.equal(document.activeElement, row);
  } finally {
    await h.close();
  }
});
