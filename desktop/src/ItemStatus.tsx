import React from 'react';
import {
  Circle20Regular,
  CircleHalfFill20Regular,
  PlayCircle20Regular,
  PauseCircle20Regular,
  SubtractCircle20Regular,
  LockClosed20Regular,
  TimerOff20Regular,
} from '@fluentui/react-icons';
import { symbols } from './TaskSymbols';
import type { ItemPresentation, ProgressKind } from '../core/item-presentation';
const icons: Record<ProgressKind, React.ComponentType> = {
  waiting: Circle20Regular,
  progress: CircleHalfFill20Regular,
  running: PlayCircle20Regular,
  'timer-paused': TimerOff20Regular,
  paused: PauseCircle20Regular,
  blocked: LockClosed20Regular,
  done: symbols.done,
  cancelled: SubtractCircle20Regular,
  'handed-off': symbols.handedOff,
  note: symbols.note,
  event: symbols.event,
  deleted: symbols.trash,
  group: symbols.group,
  reminder: symbols.reminder,
};
export function ItemStatus({ value }: { value: ItemPresentation }) {
  const Icon =
    value.kind === 'waiting' && value.dependencyWaiting ? symbols.dependency : icons[value.kind];
  return (
    <>
      <span
        className={`item-status status-${value.kind}${value.label === '待启动' ? ' status-idle' : ''}`}
        title={value.reason}
      >
        <Icon />
        <span>{value.label}</span>
      </span>
      {value.dependencyWaiting && value.label !== '等待前置' && (
        <span className="item-status status-waiting" title="前置尚未完成，仍可提前开始">
          等待前置
        </span>
      )}
    </>
  );
}
