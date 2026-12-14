export async function checkOwnershipRecords({
  win,
  js,
  click,
  button,
  input,
  key,
  capture,
  check,
  settle,
  until,
  service,
  usage,
}: any) {
  await js(`window.journalAppearance.set({theme:'light',motion:'reduce'})`);
  await click('.top-navigation [aria-label="任务"]');
  await button('全部事项', '.context-nav');
  const task = service
      .snapshot()
      .state.tasks.find((t: any) => t.title === '梳理任务树与详情的操作动线'),
    row = `[data-outline-id="${task.id}"]`;
  const before = service
    .snapshot()
    .state.sessions.filter((r: any) => r.taskId === task.id)
    .reduce((n: number, r: any) => n + r.durationMs, 0);
  await click(row + ' .tree-title>.editable-value', 1, 'right');
  await button('交接给他人…', '[role=menu]');
  await until(`!!document.querySelector('[aria-label="接手人"]')`);
  await input('[aria-label="接手人"]', '协作同事');
  await click('[aria-label="继续跟进"]');
  const future = new Date(Date.parse(service.snapshot().now) + 86400000),
    local = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}T14:00`;
  await capture('40-handoff-form');
  await click('[aria-label="确认结束相关计时"]');
  await button('保存交接', 'dialog');
  await until(`!document.querySelector('dialog')`);
  const handed = service.snapshot().state.tasks.find((t: any) => t.id === task.id);
  check(
    handed.ownership?.assignee === '协作同事' &&
      handed.status === 'handed-off' &&
      !handed.completedAt &&
      !service.snapshot().timers.some((t: any) => t.taskId === task.id),
    '原生交接只转移责任，结束并保存本项计时，关闭本人责任且不伪造完成',
  );
  check(
    service
      .snapshot()
      .state.sessions.filter((r: any) => r.taskId === task.id)
      .reduce((n: number, r: any) => n + r.durationMs, 0) >= before,
    '交接保留原投入与记录身份',
  );
  await capture('41-handed-off');
  await button('待他人跟进', '.context-nav');
  await until(`!!document.querySelector(${JSON.stringify(row)})`);
  check(
    await js(
      `document.querySelector('.ownership-control').textContent.includes('待他人 · 协作同事')`,
    ),
    '待他人跟进入口能直接找到交接事项',
  );
  await button('记录他人完成…', '.lifecycle-actions');
  await until(`!!document.querySelector('[aria-label="完成归属"]')`);
  check(
    await js(`document.querySelector('[aria-label="完成归属"]').value==='other'`),
    '交接事项完成时明确显示默认他人完成',
  );
  await capture('42-completion-attribution');
  await button('确认完成事项', 'dialog');
  await settle();
  check(
    service.snapshot().state.tasks.find((t: any) => t.id === task.id).completionBy === 'other',
    '实际完成与他人归属一起保存',
  );
  await click('.top-navigation [aria-label="回顾"]');
  await until(`!!document.querySelector('[aria-label="回顾方式侧栏"]')`);
  await button('活动记录', '[aria-label="回顾方式侧栏"]');
  await until(`!!document.querySelector('.activity-page')`);
  await capture('43-business-activities');
  check(
    await js(`document.querySelector('.activity-page').textContent.includes('交接事项')`),
    '业务活动可在回顾查看，含交接与完成变化',
  );
  await click('[aria-label="记录类型"]');
  await key('Down');
  await key('Enter');
  await until(`!!document.querySelector('.operation-table')`);
  await capture('44-lightweight-operations');
  check(
    usage.snapshot().operations.length > 0 &&
      usage
        .snapshot()
        .operations.every((r: any) =>
          Object.keys(r).every(k =>
            ['id', 'at', 'operation', 'entry', 'result', 'version'].includes(k),
          ),
        ),
    '轻量记录仅四个业务字段加记录身份与时间，无输入内容或鼠标轨迹',
  );
  await js(`window.journalAppearance.set({theme:'dark',motion:'reduce'})`);
  await capture('45-records-dark');
  for (const width of [900, 1920]) {
    win.setContentSize(width, 800);
    await settle();
    check(
      await js(`document.documentElement.scrollWidth<=innerWidth+1`),
      `${width}px 活动记录无横向溢出`,
    );
    check(
      await js(
        `document.querySelector('.break-bar').getBoundingClientRect().left>=document.querySelector('.top-navigation').getBoundingClientRect().right`,
      ),
      `${width}px 休息提醒不被侧栏导航遮挡`,
    );
    await capture(`46-records-${width}`);
  }
  win.setContentSize(1440, 940);
  await click('[aria-label="记录类型"]');
  await key('End');
  await key('Enter');
  await settle();
  check(
    usage
      .snapshot()
      .ai.some(
        (r: any) => r.phase === 'done' && r.suggestions.some((s: any) => s.state === 'applied'),
      ) && usage.snapshot().ai.some((r: any) => r.phase === 'cancelled'),
    'AI 模拟生成、逐条应用与停止均持久记录，业务变更关联 AI 来源',
  );
  check(
    await js(`document.querySelector('.shell').getBoundingClientRect().top<160`),
    '休息提示与活动页共存时无大块布局空白',
  );
  await capture('47-ai-usage-history');
  await js(`window.journalAppearance.set({theme:'light',motion:'reduce'})`);
}
