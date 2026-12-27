import type { Command, JournalState, Task } from './types';
export type CompletionBy = 'self' | 'other' | 'shared' | 'unknown';
export interface Ownership {
  assignee: string;
  followUp: boolean;
  at: string;
  note: string;
  reminder: import('./types').ItemReminder | null;
}
export interface BusinessActivity {
  id: string;
  at: string;
  operation: string;
  source: 'user' | 'ai' | 'api' | 'sync' | 'system';
  entry: string;
  version: string;
  aiRunId?: string;
  changes: { entityId: string; title: string; field: string; before: unknown; after: unknown }[];
  truncated?: boolean;
}
export const completionLabels: Record<CompletionBy, string> = {
  self: '本人完成',
  other: '他人完成',
  shared: '共同完成',
  unknown: '完成归属未注明',
};
export function ownershipLabel(t: Task) {
  return t.ownership
    ? `${t.ownership.followUp ? '待他人' : '已交接'} · ${t.ownership.assignee}`
    : '本人负责';
}
export function isPersonalTask(t: Task) {
  return !t.ownership;
}
export const activityLabels: Record<string, string> = {
  'dependency.set': '调整前置事项',
  'dependency.chain': '设置事项顺序',
  'item.handoff': '交接事项',
  'item.reclaim': '重新接手',
  'item.completion': '调整完成归属',
  'task.status': '调整结束状态',
  'item.change': '调整事项状态',
  'outline.create': '新增事项',
  'capture.create': '快速记录',
  'task.save': '保存事项',
  'project.save': '保存项目',
  'outline.patch': '编辑事项',
  'outline.move': '移动事项',
  'item.focus': '调整星标',
  'task.plan': '调整计划',
  'focus.start': '开始计时',
  'focus.start-unassigned': '先计时',
  'focus.switch': '切换计时',
  'focus.pause': '暂停计时',
  'focus.resume': '恢复计时',
  'focus.stop': '结束计时',
  'focus.set-start': '调整开始时间',
  'session.manual': '补记或校正投入',
  'session.summary': '记录进展',
  'session.assign': '关联投入',
  'session.delete': '删除投入',
  'session.restore': '恢复投入',
  'estimate.add': '调整剩余估计',
  'review.save': '记录复盘',
  'item-review.configure': '调整审视计划',
  'item-review.batch-configure': '批量调整审视计划',
  'item-review.defer': '推迟审视',
  'history.undo': '撤销操作',
  'history.redo': '重做操作',
  'item.undo': '撤销事项状态',
  'organize.undo': '撤销整理',
  'items.batch': '批量整理',
  'calendar.save': '日历安排',
  'view.save': '保存视图',
  'view.delete': '删除视图',
  'note.update': '编辑笔记',
  'note.link-task': '关联任务',
  'note.unlink-task': '解除任务关联',
  'note.create-task': '从笔记生成任务',
  'note.add': '添加笔记',
  'reminder.stop': '停止提醒',
  'reminder.schedule': '调整提醒安排',
  'reminder.create': '新增提醒',
  'reminder.update': '编辑提醒',
  'reminder.convert': '转为纯提醒',
  'reminder.snooze': '稍后提醒',
  'reminder.dismiss': '确认提醒',
  'reminder.snooze-all': '稍后提醒全部',
  'reminder.settings': '修改提醒设置',
  'inbox.organize': '整理收件箱',
  'inbox-review.settings': '调整收件箱提醒',
  'inbox-review.dismiss': '确认收件箱提醒',
  'inbox-review.snooze': '稍后整理收件箱',
  'work-day.choose': '调整今天做',
  'work-day.edit': '调整当天安排',
  'work-rhythm.set': '调整每周安排',
  'hand.start': '开始手头事项计时',
  'hand.convert': '手头事项转为任务',
  'recurrence.set': '调整重复安排',
  'event.save': '保存事件',
  'item-reminder.set': '设置事项提醒',
  'item-reminder.snooze': '稍后提醒事项',
  'item-reminder.dismiss': '确认本次提醒',
  'item-review.mark': '完成事项审视',
  'item-review.undo': '撤销事项审视',
  'tag.attach': '添加标签',
  'tag.detach': '移除标签',
  'tag.rename': '重命名标签',
  'tag.delete': '删除标签',
  'outline.undo': '撤销层级调整',
  'project.archive': '归档项目',
  'task.select': '选中任务',
  'session.next-action': '记录下次从哪开始',
  'break.start': '开始休息',
  'break.finish': '结束休息',
  'break.acknowledge': '确认休息结束',
  'break.continue': '休息后继续专注',
  'break.stop': '停止休息',
  'settings.save': '保存设置',
};
export function validateOwnership(task: Task) {
  const o = task.ownership;
  if (task.status === 'handed-off' && !o) throw Error('已交接事项缺少责任记录。');
  if (o != null) {
    if (
      typeof o.assignee !== 'string' ||
      !o.assignee.trim() ||
      o.assignee.length > 120 ||
      typeof o.followUp !== 'boolean' ||
      typeof o.note !== 'string' ||
      o.note.length > 2000 ||
      !Number.isFinite(Date.parse(o.at)) ||
      (!o.followUp && o.reminder)
    )
      throw Error('交接记录无效。');
  }
  if (task.completionBy !== undefined && !Object.hasOwn(completionLabels, task.completionBy))
    throw Error('完成归属无效。');
}
