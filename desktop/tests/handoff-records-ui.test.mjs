import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';
test('frozen Electron-style preload bridge supports attributed commands without proxy invariant failures', async () => {
  const h = await appDom({ freeze: true });
  try {
    const id = h.add('冻结桥接');
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(h.query(`[data-outline-id="${id}"]`));
    await h.click(h.button('交接给他人…'));
    await h.input(h.label('接手人'), '同事');
    await h.click(h.button('保存交接', h.query('dialog')));
    assert.equal(h.get(id).ownership.assignee, '同事');
    assert.equal(document.querySelector('dialog'), null);
  } finally {
    await h.close();
  }
});
test('handoff can be cancelled without writing, explicit selection preserves child responsibility, completion attribution is visible', async () => {
  const h = await appDom();
  try {
    const root = h.add('交付资料'),
      child = h.add('自己继续校对', root);
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(h.query(`[data-outline-id="${root}"]`));
    await h.click(h.button('交接给他人…', h.query('.ownership-control')));
    await h.input(h.label('接手人'), '张三');
    await h.click(h.button('取消', h.query('dialog')));
    assert.equal(h.get(root).ownership, undefined);
    await h.context(h.query(`[data-outline-id="${root}"]`));
    await h.click(h.button('交接给他人…', h.query('[role=menu]')));
    await h.input(h.label('接手人'), '张三');
    await h.click(h.button('保存交接', h.query('dialog')));
    assert.equal(h.get(root).ownership.assignee, '张三');
    assert.equal(
      h.service.snapshot().state.activities.findLast(a => a.operation === 'item.handoff').entry,
      'items.context',
    );
    assert.equal(h.get(child).ownership, undefined);
    assert.match(h.query('.ownership-control').textContent, /已交接 · 张三/);
    await h.click(h.label('更多视图'));
    await h.click(h.button('已交接', h.query('[aria-label="事项视图"]')));
    assert.equal(
      h.query('[aria-label="事项视图"]').querySelectorAll('[aria-pressed=true]').length,
      1,
    );
    assert.ok(h.query(`[data-outline-id="${root}"]`));
    assert.equal(document.querySelector(`[data-outline-id="${child}"]`), null);
    await h.command({ type: 'task.status', payload: { id: child, status: 'done' } });
    await h.click(h.button('记录他人完成…', h.query('.lifecycle-actions')));
    assert.equal(h.label('完成归属').value, 'other');
    await h.click(h.button('确认完成事项', h.query('dialog')));
    assert.equal(h.get(root).completionBy, 'other');
    await h.click(h.label('回顾'));
    await h.click(h.button('活动记录', h.query('[aria-label="回顾方式侧栏"]')));
    assert.match(h.query('.activity-page').textContent, /交接事项/);
    await h.input(h.label('活动来源'), 'user');
    assert.match(h.query('.activity-page').textContent, /张三/);
  } finally {
    await h.close();
  }
});
test('handoff pending save locks close and preserves a failed draft for retry', async () => {
  const h = await appDom();
  try {
    const id = h.add('等待交接');
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(h.query(`[data-outline-id="${id}"]`));
    await h.click(h.button('交接给他人…'));
    await h.input(h.label('接手人'), '张三');
    let reject;
    const real = window.journal.command;
    window.journal.command = c =>
      c.type === 'item.handoff' ? new Promise((_, no) => (reject = no)) : real(c);
    await h.click(h.button('保存交接', h.query('dialog')));
    assert.equal(h.query('dialog').getAttribute('aria-busy'), 'true');
    assert.equal(h.label('关闭', h.query('dialog')).disabled, true);
    await h.action(() => reject(Error('保存暂不可用')));
    assert.equal(h.label('接手人').value, '张三');
    assert.match(h.query('dialog [role=alert]').textContent, /保存暂不可用/);
    window.journal.command = real;
    await h.click(h.button('保存交接', h.query('dialog')));
    assert.equal(h.get(id).ownership.assignee, '张三');
  } finally {
    await h.close();
  }
});
test('business activity is live, searchable by display name and independent of private usage history', async () => {
  let reads = 0;
  const h = await appDom({
    usage: {
      record: async () => {},
      snapshot: async () => {
        reads++;
        return { enabled: true, error: null, operations: [], ai: [] };
      },
    },
  });
  try {
    const id = h.add('走访提纲');
    h.service.execute({ type: 'tag.attach', payload: { id, name: '调研' } });
    await h.mount();
    await h.click(h.label('回顾'));
    await h.click(h.button('活动记录', h.label('回顾方式侧栏')));
    assert.equal(reads, 0);
    assert.doesNotMatch(h.query('.activity-page').textContent, /刷新记录|tag\.attach/);
    await h.input(h.label('查找活动操作'), ' 添加标签 ');
    assert.equal(document.querySelectorAll('.activity-row').length, 1);
    assert.equal(h.query('.activity-row strong').textContent, '添加标签');
    await h.click(h.button('清除筛选'));
    assert.equal(h.label('查找活动操作').value, '');
    await h.input(h.label('记录类型'), 'operations');
    assert.equal(reads, 1);
    await h.click(h.button('刷新记录'));
    assert.equal(reads, 2);
  } finally {
    await h.close();
  }
});
test('local operation and AI history are reachable, have no pointer/text columns, and clearing requires confirmation', async () => {
  let value = {
      enabled: true,
      error: null,
      operations: [
        {
          id: 'one',
          at: '2026-10-31T00:00:00Z',
          operation: 'focus.start',
          entry: 'items.row',
          result: 'success',
          version: '0.29.0',
        },
      ],
      ai: [],
    },
    clears = 0;
  const bridge = {
    snapshot: async () => value,
    record: async () => {},
    configure: async enabled => (value = { ...value, enabled }),
    clear: async () => {
      clears++;
      value = { ...value, operations: [] };
      return value;
    },
    export: async () => null,
  };
  const h = await appDom({ usage: bridge });
  try {
    await h.mount();
    await h.click(h.label('回顾'));
    await h.click(h.button('活动记录', h.query('[aria-label="回顾方式侧栏"]')));
    await h.input(h.label('记录类型'), 'operations');
    assert.match(h.query('.operation-table').textContent, /操作入口结果版本/);
    assert.match(h.query('.operation-table').textContent, /事项行按钮/);
    await h.click(h.button('清空轻量操作记录…'));
    assert.equal(clears, 0);
    await h.click(h.button('返回', h.query('dialog')));
    assert.equal(clears, 0);
    await h.click(h.button('清空轻量操作记录…'));
    await h.click(h.button('确认清理', h.query('dialog')));
    assert.equal(clears, 1);
    assert.equal(h.query('.operation-table tbody').children.length, 0);
  } finally {
    await h.close();
  }
});

test('failed local-record cleanup keeps confirmation available for retry', async () => {
  let attempts = 0;
  const value = { enabled: true, error: null, operations: [], ai: [] },
    bridge = {
      snapshot: async () => value,
      record: async () => {},
      clear: async () => {
        if (++attempts === 1) throw Error('temporary write failure');
        return value;
      },
    };
  const h = await appDom({ usage: bridge });
  try {
    await h.mount();
    await h.click(h.label('回顾'));
    await h.click(h.button('活动记录', h.query('[aria-label="回顾方式侧栏"]')));
    await h.input(h.label('记录类型'), 'operations');
    await h.click(h.button('清空轻量操作记录…'));
    await h.click(h.button('确认清理', h.query('dialog')));
    assert.ok(document.querySelector('dialog'));
    assert.match(h.query('[role=alert]').textContent, /未完成/);
    await h.click(h.button('确认清理', h.query('dialog')));
    assert.equal(attempts, 2);
    assert.equal(document.querySelector('dialog'), null);
  } finally {
    await h.close();
  }
});

test('closed handoff leaves default work, remains explicitly reachable, and reclaim reopens without restarting', async () => {
  const h = await appDom();
  try {
    const id = h.add('交接后关闭'),
      other = h.add('其他待办');
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(h.query(`[data-outline-id="${id}"]`));
    await h.click(h.button('交接给他人…'));
    await h.input(h.label('接手人'), '同事');
    await h.click(h.button('保存交接', h.query('dialog')));
    assert.equal(h.get(id).status, 'handed-off');
    assert.equal(h.get(id).completedAt, null);
    await h.click(h.query(`[data-outline-id="${other}"]`));
    assert.equal(document.querySelector(`[data-outline-id="${id}"]`), null);
    await h.click(h.label('更多视图'));
    await h.click(h.button('已交接', h.query('[aria-label="事项视图"]')));
    await h.click(h.query(`[data-outline-id="${id}"]`));
    assert.equal(h.label('完成交接后关闭').disabled, true);
    assert.match(h.query('.ownership-control').textContent, /本人责任已关闭/);
    assert.ok(h.button('记录他人完成…', h.query('.lifecycle-actions')));
    await h.click(h.button('重新接手', h.query('.lifecycle-actions')));
    assert.equal(h.get(id).status, 'open');
    assert.equal(h.get(id).ownership, null);
    assert.equal(h.service.snapshot().timers.length, 0);
    await h.click(h.button('全部任务', h.query('[aria-label="事项视图"]')));
    assert.ok(h.query(`[data-outline-id="${id}"]`));
  } finally {
    await h.close();
  }
});
